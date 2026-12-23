import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { formatCurrency } from '../../utils/mathHelpers';
import { useGameStore } from '../../store/useGameStore';
import { COLORS, FONTS } from '../../styles/theme';
import { Icon } from './Icon';
import { Sheet } from './kit';

/** Historique de la partie, comme une feuille de score tenue tour par tour. */
export const GameLogPanel = () => {
  const isOpen = useGameStore(s => s.isGameLogOpen);
  const setIsOpen = useGameStore(s => s.setIsGameLogOpen);
  const gameLog = useGameStore(s => s.gameLog);
  if (!isOpen) return null;

  return (
    <Sheet title="Journal" onClose={() => setIsOpen(false)}>
      {gameLog.length === 0 && <Text style={styles.message}>Rien pour le moment.</Text>}
      {gameLog.map((entry, i) => (
        <React.Fragment key={i}>
          {entry.turn !== gameLog[i - 1]?.turn && <Text style={[styles.turn, i > 0 && styles.turnNext]}>Tour {entry.turn}</Text>}
          <View style={styles.entry}>
            <Icon name={entry.icon} size={18} color={COLORS.inkSoft} />
            <Text style={styles.message}>{entry.message}</Text>
            {!!entry.amount && (
              <Text style={[styles.amount, { color: entry.amount > 0 ? COLORS.green : COLORS.red }]}>
                {entry.amount > 0 ? '+' : ''}{formatCurrency(entry.amount)}
              </Text>
            )}
          </View>
        </React.Fragment>
      ))}
    </Sheet>
  );
};

const styles = StyleSheet.create({
  turn: { color: COLORS.ink, fontSize: 18, fontFamily: FONTS.bold },
  turnNext: { marginTop: 14 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  message: { flex: 1, color: COLORS.ink, fontSize: 17, lineHeight: 21, fontFamily: FONTS.regular },
  amount: { fontSize: 17, fontFamily: FONTS.bold },
});
