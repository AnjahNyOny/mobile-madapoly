import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { BoardSpace, COLOR_GROUPS, STATIC_BOARD } from '../../constants';
import { useGameStore } from '../../store/useGameStore';
import { COLORS, FONTS } from '../../styles/theme';
import { MiniDeed } from './DeedCard';

const GROUP_ORDER = [...Object.keys(COLOR_GROUPS), 'railroad', 'utility'];
const groupKey = (s: BoardSpace) => s.color ?? s.type;

/** Titres du joueur, rangés par couleur. */
export const useDeedGroups = (playerId: string | null | undefined): BoardSpace[][] => {
  const board = useGameStore(s => s.board);
  if (!playerId) return [];
  const owned = STATIC_BOARD.filter(s => board[s.id]?.ownerId === playerId);
  return GROUP_ORDER.map(k => owned.filter(s => groupKey(s) === k)).filter(g => g.length > 0);
};

/** Téléphone : la main du joueur en éventail. Un appui ouvre tous ses titres. */
export const DeedFan = ({ playerId, width, canBuild, onPress }: {
  playerId: string; width: number; canBuild: boolean; onPress: () => void;
}) => {
  const deeds = useDeedGroups(playerId).flat();
  const cardWidth = 40;
  const step = Math.min(20, (width - cardWidth) / Math.max(1, deeds.length - 1));
  const total = cardWidth + step * (deeds.length - 1);
  return (
    <TouchableOpacity
      style={[styles.fan, { width }]}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={canBuild ? 'Construire' : 'Mes titres'}
    >
      {deeds.length === 0 && <View style={styles.empty}><Text style={styles.emptyText}>Vos titres</Text></View>}
      {deeds.map((space, i) => {
        const t = deeds.length > 1 ? i / (deeds.length - 1) - 0.5 : 0;
        return (
          <View
            key={space.id}
            style={[styles.fanCard, {
              left: (width - total) / 2 + i * step,
              transform: [{ translateY: Math.abs(t) * 10 }, { rotate: `${t * 22}deg` }],
            }]}
          >
            <MiniDeed space={space} width={cardWidth} named={false} />
          </View>
        );
      })}
      {canBuild && <View style={styles.build}><Text style={styles.buildText}>Construire</Text></View>}
    </TouchableOpacity>
  );
};

/** Ordinateur : les titres étalés sur la table, une pile par couleur. */
export const DeedPiles = ({ playerId, onOpen }: { playerId: string; onOpen: (spaceId: string) => void }) => {
  const groups = useDeedGroups(playerId);
  const board = useGameStore(s => s.board);
  if (groups.length === 0) return <Text style={styles.hint}>Vos titres de propriété seront posés ici.</Text>;
  return (
    <View style={styles.piles}>
      {groups.map(group => (
        <View key={group[0].id}>
          {group.map((space, i) => (
            <View key={space.id} style={i > 0 && styles.stacked}>
              <MiniDeed
                space={space}
                width={76}
                houses={board[space.id]?.houseCount}
                mortgaged={board[space.id]?.isMortgaged}
                onPress={() => onOpen(space.id)}
              />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  fan: { height: 74, justifyContent: 'flex-end' },
  fanCard: { position: 'absolute', top: 6 },
  empty: {
    alignSelf: 'center', width: 58, height: 62, borderRadius: 4, borderWidth: 1.5, borderStyle: 'dashed',
    borderColor: COLORS.clothText, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.cloth,
  },
  emptyText: { color: COLORS.clothText, fontSize: 15, lineHeight: 17, fontFamily: FONTS.regular, textAlign: 'center' },
  build: { alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 3, backgroundColor: COLORS.green },
  buildText: { color: COLORS.onColor, fontSize: 16, fontFamily: FONTS.bold },

  piles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stacked: { marginTop: -52 },
  hint: { color: COLORS.clothText, fontSize: 18, fontFamily: FONTS.regular, textAlign: 'center' },
});
