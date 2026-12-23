import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { useGameStore } from '../../store/useGameStore';
import { COLORS, FONTS, LIFT, RADIUS } from '../../styles/theme';
import { Button } from './kit';
import { liquidationValue } from '../../engine/rules';
import { formatCurrency } from '../../utils/mathHelpers';

/** Affiché au joueur local à découvert : il choisit quoi vendre avant la faillite. */
export const DebtPanel = () => {
  const player = useGameStore((s) => s.players[s.currentPlayerIndex]);
  const board = useGameStore((s) => s.board);
  const creditor = useGameStore((s) => s.players.find(p => p.id === s.debtCreditorId)?.name);
  const settleDebt = useGameStore((s) => s.settleDebt);
  const openProperties = useGameStore((s) => s.setSelectedPlayerIdForProps);
  if (!player) return null;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Il vous manque {formatCurrency(-player.balance)}</Text>
      <Text style={styles.subtitle}>
        Dette envers {creditor ?? 'la banque'}. Vos titres peuvent rapporter {formatCurrency(liquidationValue(player.id, board))}.
      </Text>
      <View style={styles.row}>
        <Button style={styles.fill} label="Vendre pour moi" onPress={settleDebt} />
        <Button style={styles.fill} kind="primary" label="Choisir quoi vendre" onPress={() => openProperties(player.id)} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { width: 380, maxWidth: '96%', padding: 14, borderRadius: RADIUS, borderTopWidth: 6, borderTopColor: COLORS.red, backgroundColor: COLORS.paper, ...LIFT },
  title: { color: COLORS.ink, fontSize: 24, fontFamily: FONTS.bold },
  subtitle: { color: COLORS.ink, fontSize: 17, lineHeight: 22, fontFamily: FONTS.regular, marginTop: 2 },
  row: { flexDirection: 'row', gap: 8, marginTop: 12 },
  fill: { flex: 1 },
});
