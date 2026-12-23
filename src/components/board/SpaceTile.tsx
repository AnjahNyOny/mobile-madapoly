import React from 'react';
import { Image, StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { useGameStore } from '../../store/useGameStore';
import { BoardSpace } from '../../constants';
import { SIDE_TILE_WIDTH, TileLayout } from '../../utils/mathHelpers';

interface SpaceTileProps {
  space: BoardSpace;
  layout: TileLayout;
}

import { Icon } from '../ui/Icon';
import { TILE_ART } from '../../constants/tileArt';
import { COLORS, FONTS } from '../../styles/theme';

/** Largeur approximative d'un texte en Barlow Condensed gras, en multiples de la taille de police. */
const textEm = (text: string) =>
  [...text].reduce((sum, c) => sum + (/[mwMW]/.test(c) ? 0.74 : /[A-ZÉ]/.test(c) ? 0.54 : /[itrljfI' -]/.test(c) ? 0.31 : 0.49), 0);

/** Plus grande taille à laquelle le nom tient sur deux lignes, sans mot coupé. */
const fitFontSize = (name: string, width: number, max: number) => {
  const words = name.split(' ');
  const twoLineWidths = words.slice(1).map((_, i) =>
    Math.max(textEm(words.slice(0, i + 1).join(' ')), textEm(words.slice(i + 1).join(' '))));
  return Math.min(max, width / Math.min(textEm(name), ...twoLineWidths));
};

/** Épaisseur de la bande de couleur, en part de la profondeur de la case. */
const STRIP = 0.2;

/**
 * Une case du plateau, imprimée comme une petite affiche :
 * bande de couleur côté centre, illustration, nom et prix.
 * Le texte n'est jamais tourné, pour rester lisible sur téléphone.
 */
export const SpaceTile = React.memo(({ space, layout }: SpaceTileProps) => {
  const { x, y, width, height, isCorner, side } = layout;
  const setSelectedSpaceIdForDetail = useGameStore(s => s.setSelectedSpaceIdForDetail);
  const houseCount = useGameStore(s => s.board[space.id]?.houseCount || 0);
  const isMortgaged = useGameStore(s => s.board[space.id]?.isMortgaged || false);

  const isUpright = side === 'bottom' || side === 'top';
  const hasColor = !!space.color && !isCorner;
  const strip = hasColor ? (isUpright ? height : width) * STRIP : 0;
  const inner = { width: width - (isUpright ? 0 : strip), height: height - (isUpright ? strip : 0) };

  const nameSize = fitFontSize(space.name, inner.width - 5, SIDE_TILE_WIDTH * (isCorner ? 0.25 : 0.205));
  const priceSize = SIDE_TILE_WIDTH * 0.175;
  // L'illustration occupe toute la largeur ; le texte garde deux lignes et un prix
  const artHeight = isCorner ? height * 0.72 : isUpright ? inner.width * 0.54 : inner.height * 0.5;

  const buildingColor = space.color === '#FEDB01' ? COLORS.ink : COLORS.onColor;
  const band = hasColor && (
    <View style={[styles.band, { backgroundColor: space.color, flexDirection: isUpright ? 'row' : 'column' },
      isUpright ? { width: '100%', height: strip } : { height: '100%', width: strip }]}
    >
      {houseCount === 5
        ? <Icon name="office-building" size={strip * 0.85} color={buildingColor} />
        : Array.from({ length: houseCount }, (_, i) => <Icon key={i} name="home" size={strip * 0.72} color={buildingColor} />)}
    </View>
  );
  const bandFirst = side === 'bottom' || side === 'right';

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => setSelectedSpaceIdForDetail(space.id)}
      style={[styles.tile, { left: x, top: y, width, height, flexDirection: isUpright ? 'column' : 'row' }]}
    >
      {bandFirst && band}
      <View style={[styles.content, isMortgaged && styles.mortgaged]}>
        <Image source={TILE_ART[space.id]} style={{ width: '100%', height: artHeight }} resizeMode="cover" />
        <View style={styles.label}>
          <Text
            style={[styles.name, { fontSize: nameSize, lineHeight: nameSize * 1.04, paddingBottom: nameSize * 0.14, marginBottom: -nameSize * 0.14 }]}
            numberOfLines={2}
            allowFontScaling={false}
          >
            {space.name}
          </Text>
          {space.price !== undefined && (
            <Text style={[styles.price, { fontSize: priceSize, lineHeight: priceSize * 1.15 }]} allowFontScaling={false}>
              {isMortgaged ? 'Hypothéqué' : `${space.price} AR`}
            </Text>
          )}
        </View>
      </View>
      {!bandFirst && band}
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  tile: { position: 'absolute', overflow: 'hidden', borderWidth: 0.75, borderColor: COLORS.ink, backgroundColor: COLORS.paper },
  band: { alignItems: 'center', justifyContent: 'center' },
  content: { flex: 1 },
  mortgaged: { opacity: 0.45 },
  label: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 1 },
  name: { color: COLORS.ink, fontFamily: FONTS.bold, textAlign: 'center' },
  price: { color: COLORS.ink, fontFamily: FONTS.regular, textAlign: 'center' },
});
