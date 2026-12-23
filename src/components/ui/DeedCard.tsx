import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { BoardSpace } from '../../constants';
import { TILE_ART } from '../../constants/tileArt';
import { COLORS, FONTS, LIFT, RADIUS } from '../../styles/theme';
import { Icon } from './Icon';

/** Couleur d'en-tête : celle du groupe, encre pour les transports et services. */
export const deedColor = (space: BoardSpace) => space.color ?? COLORS.ink;
const headerText = (space: BoardSpace) => (space.color === '#FEDB01' ? COLORS.ink : COLORS.onColor);

const TYPE_LABEL: Partial<Record<BoardSpace['type'], string>> = {
  property: 'Titre de propriété',
  railroad: 'Transport',
  utility: 'Service public',
};

/** Lignes de loyer imprimées sur le titre. */
const rentRows = (space: BoardSpace): [string, string][] => {
  const r = space.rent ?? [];
  if (space.type === 'property') {
    return [
      ['Terrain nu', `${r[0]}`], ['1 maison', `${r[1]}`], ['2 maisons', `${r[2]}`],
      ['3 maisons', `${r[3]}`], ['4 maisons', `${r[4]}`], ['Hôtel', `${r[5]}`],
    ];
  }
  if (space.type === 'railroad') return r.map((v, i) => [i ? `${i + 1} transports` : '1 transport', `${v}`]);
  if (space.type === 'utility') return [['1 service', '4 × les dés'], ['2 services', '10 × les dés']];
  return [];
};

/**
 * Titre de propriété, imprimé comme la carte d'un vrai jeu.
 * `level` surligne le loyer en vigueur (indice de la ligne).
 */
export const DeedCard = ({ space, level, stamp, help }: {
  space: BoardSpace; level?: number | null; stamp?: string; help?: string;
}) => {
  const rows = rentRows(space);
  // Petit écran : l'illustration se réduit à un bandeau pour garder les boutons visibles
  const isShort = useWindowDimensions().height < 720;
  const square = ['0', '10', '20', '30'].includes(space.id);
  return (
    <View style={styles.card}>
      <View style={[styles.header, { backgroundColor: deedColor(space) }]}>
        {TYPE_LABEL[space.type] && <Text style={[styles.type, { color: headerText(space) }]}>{TYPE_LABEL[space.type]}</Text>}
        <Text style={[styles.name, { color: headerText(space) }]}>{space.name}</Text>
      </View>
      <View style={[styles.art, square && styles.artSquare, isShort && !square && styles.artShort]}>
        <Image source={TILE_ART[space.id]} style={styles.artImage} resizeMode="cover" />
      </View>
      <View style={styles.body}>
        {help && <Text style={styles.help}>{help}</Text>}
        {rows.map(([label, value], i) => (
          <View key={label} style={[styles.row, i === level && styles.rowCurrent]}>
            <Text style={[styles.rowText, i === level && styles.rowTextCurrent]}>{label}</Text>
            <Text style={[styles.rowText, styles.rowValue]}>{value}</Text>
          </View>
        ))}
        {space.type === 'property' && (
          <Text style={styles.small}>Loyer nu doublé avec toute la couleur. Une maison coûte {space.buildCost} AR.</Text>
        )}
      </View>
      {space.price !== undefined && (
        <View style={styles.footer}>
          <Text style={styles.footerLabel}>{space.type === 'tax' ? 'À payer' : 'Prix'}</Text>
          <Text style={styles.price}>{space.price} AR</Text>
        </View>
      )}
      {stamp && <View style={styles.stamp} pointerEvents="none"><Text style={styles.stampText}>{stamp}</Text></View>}
    </View>
  );
};

/** Petit titre : main du joueur, liste des biens, échanges. */
export const MiniDeed = ({ space, width, houses = 0, mortgaged, selected, onPress, named = true }: {
  space: BoardSpace; width: number; houses?: number; mortgaged?: boolean; selected?: boolean; onPress?: () => void; named?: boolean;
}) => {
  const content = (
    <>
      <View style={[styles.miniHeader, { height: width * 0.24, backgroundColor: deedColor(space) }]}>
        {houses === 5
          ? <Icon name="office-building" size={width * 0.2} color={headerText(space)} />
          : Array.from({ length: houses }, (_, i) => <Icon key={i} name="home" size={width * 0.18} color={headerText(space)} />)}
      </View>
      <Image source={TILE_ART[space.id]} style={{ width: '100%', height: width * (named ? 0.58 : 0.95) }} resizeMode="cover" />
      {named && (
        <View style={styles.miniBody}>
          <Text style={[styles.miniName, { fontSize: Math.max(12, width * 0.165) }]} numberOfLines={2}>{space.name}</Text>
        </View>
      )}
      {mortgaged && <View style={styles.miniMortgaged}><Text style={styles.miniMortgagedText}>Hypothéqué</Text></View>}
      {selected && <View style={styles.miniCheck}><Icon name="check-bold" size={16} color={COLORS.onColor} /></View>}
    </>
  );
  const style = [styles.mini, { width }, selected && styles.miniSelected];
  return onPress
    ? <TouchableOpacity style={style} onPress={onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={space.name} accessibilityState={{ selected }}>{content}</TouchableOpacity>
    : <View style={style}>{content}</View>;
};

const styles = StyleSheet.create({
  card: { width: '100%', padding: 8, borderRadius: RADIUS + 3, backgroundColor: COLORS.paper, ...LIFT },
  header: { alignItems: 'center', paddingVertical: 8, paddingHorizontal: 8 },
  type: { fontSize: 13, fontFamily: FONTS.regular },
  name: { fontSize: 27, lineHeight: 30, fontFamily: FONTS.bold, textAlign: 'center' },
  art: { width: '100%', aspectRatio: 1.85, overflow: 'hidden' },
  artSquare: { aspectRatio: 1 },
  artShort: { aspectRatio: 4.2 },
  artImage: { width: '100%', height: '100%' },
  body: { paddingHorizontal: 8, paddingTop: 8, paddingBottom: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6, paddingVertical: 1.5 },
  rowCurrent: { backgroundColor: COLORS.yellow },
  rowText: { color: COLORS.ink, fontSize: 17, fontFamily: FONTS.regular },
  rowTextCurrent: { fontFamily: FONTS.bold },
  rowValue: { fontFamily: FONTS.bold },
  small: { color: COLORS.inkSoft, fontSize: 14, lineHeight: 17, fontFamily: FONTS.regular, textAlign: 'center', marginTop: 6 },
  help: { color: COLORS.ink, fontSize: 18, lineHeight: 23, fontFamily: FONTS.regular, textAlign: 'center', paddingVertical: 8 },
  footer: {
    flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between',
    paddingHorizontal: 14, paddingTop: 6, paddingBottom: 2, borderTopWidth: 1.5, borderTopColor: COLORS.ink,
  },
  footerLabel: { color: COLORS.ink, fontSize: 18, fontFamily: FONTS.regular },
  price: { color: COLORS.ink, fontSize: 28, fontFamily: FONTS.bold },
  stamp: {
    position: 'absolute', left: 0, right: 0, top: '38%', alignItems: 'center', transform: [{ rotate: '-12deg' }],
  },
  stampText: {
    color: COLORS.red, fontSize: 30, fontFamily: FONTS.bold, paddingHorizontal: 14, paddingVertical: 2,
    borderWidth: 4, borderColor: COLORS.red, backgroundColor: COLORS.paper,
  },

  mini: { padding: 3, borderRadius: 4, backgroundColor: COLORS.paper, borderWidth: 1, borderColor: COLORS.line },
  miniSelected: { borderColor: COLORS.green, backgroundColor: COLORS.green },
  miniHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  miniBody: { height: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.paper },
  miniName: { color: COLORS.ink, lineHeight: 15, fontFamily: FONTS.bold, textAlign: 'center' },
  miniMortgaged: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,253,246,0.72)' },
  miniMortgagedText: { color: COLORS.red, fontSize: 13, fontFamily: FONTS.bold, transform: [{ rotate: '-14deg' }] },
  miniCheck: {
    position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.green,
  },
});
