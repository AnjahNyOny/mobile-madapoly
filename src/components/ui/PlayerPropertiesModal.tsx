import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { useGameStore } from '../../store/useGameStore';
import { COLOR_GROUPS } from '../../constants';
import { COLORS, FONTS } from '../../styles/theme';
import { formatCurrency } from '../../utils/mathHelpers';
import { buildableIds, computeNetWorth } from '../../engine/rules';
import { useDeedGroups } from './DeedHand';
import { MiniDeed } from './DeedCard';
import { Sheet } from './kit';

/** Les titres d'un joueur, rangés par couleur. Un appui ouvre le titre. */
export const PlayerPropertiesModal = () => {
  const playerId = useGameStore(s => s.selectedPlayerIdForProps);
  const close = useGameStore(s => s.setSelectedPlayerIdForProps);
  const player = useGameStore(s => s.players.find(p => p.id === playerId));
  const board = useGameStore(s => s.board);
  const openDetail = useGameStore(s => s.setSelectedSpaceIdForDetail);
  const groups = useDeedGroups(playerId);
  if (!player) return null;

  const buildable = buildableIds(player, board);

  return (
    <Sheet
      title={player.name}
      subtitle={`${formatCurrency(player.balance)} en main, fortune totale ${formatCurrency(computeNetWorth(player, board))}`}
      onClose={() => close(null)}
    >
      {groups.length === 0 && <Text style={styles.empty}>Aucun titre de propriété pour le moment.</Text>}
      {groups.map(group => {
        const colorIds = group[0].color ? COLOR_GROUPS[group[0].color] : null;
        const total = colorIds?.length ?? (group[0].type === 'railroad' ? 4 : 2);
        const canBuild = group.some(s => buildable.includes(s.id));
        return (
          <View key={group[0].id} style={styles.group}>
            <Text style={[styles.groupTitle, canBuild && styles.groupBuild]}>
              {group[0].type === 'railroad' ? 'Transports ' : group[0].type === 'utility' ? 'Services ' : ''}{group.length} sur {total}
              {canBuild ? ' : touchez un titre pour construire' : ''}
            </Text>
            <View style={styles.cards}>
              {group.map(space => (
                <MiniDeed
                  key={space.id}
                  space={space}
                  width={92}
                  houses={board[space.id].houseCount}
                  mortgaged={board[space.id].isMortgaged}
                  onPress={() => openDetail(space.id)}
                />
              ))}
            </View>
          </View>
        );
      })}
    </Sheet>
  );
};

const styles = StyleSheet.create({
  empty: { color: COLORS.inkSoft, fontSize: 18, fontFamily: FONTS.regular, textAlign: 'center', paddingVertical: 24 },
  group: { marginBottom: 18 },
  groupTitle: { color: COLORS.inkSoft, fontSize: 16, fontFamily: FONTS.regular, marginBottom: 6 },
  groupBuild: { color: COLORS.green, fontFamily: FONTS.bold },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
});
