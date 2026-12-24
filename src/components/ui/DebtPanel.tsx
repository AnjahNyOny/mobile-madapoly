import { Icon } from './Icon';
import React from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { useGameStore } from '../../store/useGameStore';
import { COLORS, BORDER_RADIUS } from '../../styles/theme';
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
      <Text style={styles.title}><Icon name="lifebuoy" size={17} color={COLORS.danger} /> Il vous manque {formatCurrency(-player.balance)}</Text>
      <Text style={styles.subtitle}>
        Dette envers {creditor ?? 'la banque'}. Vos biens peuvent rapporter {formatCurrency(liquidationValue(player.id, board))}.
      </Text>
      <View style={styles.row}>
        <TouchableOpacity style={[styles.button, styles.primary]} onPress={() => openProperties(player.id)} activeOpacity={0.8}>
          <Text style={styles.buttonText}>Choisir quoi vendre</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.button} onPress={settleDebt} activeOpacity={0.8}>
          <Text style={styles.buttonText}>Vendre pour moi</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: 340,
    maxWidth: '94%',
    padding: 16,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: '#341A14',
    borderWidth: 1,
    borderColor: COLORS.danger,
  },
  title: { color: COLORS.white, fontSize: 17, fontFamily: 'LilitaOne_400Regular' },
  subtitle: { color: '#DDBFA1', fontSize: 13, lineHeight: 18, fontFamily: 'Inter_400Regular', marginTop: 6 },
  row: { flexDirection: 'row', gap: 8, marginTop: 14 },
  button: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: COLORS.primary },
  buttonText: { color: COLORS.white, fontSize: 13, fontFamily: 'Inter_700Bold', textAlign: 'center' },
});
