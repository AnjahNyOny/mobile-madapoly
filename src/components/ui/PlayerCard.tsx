import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { playerColor, playerTextColor } from '../../constants/players';
import { formatCurrency } from '../../utils/mathHelpers';
import { useGameStore } from '../../store/useGameStore';
import { Player } from '../../types';
import { COLORS, FONTS, LIFT } from '../../styles/theme';
import { Icon } from './Icon';
import { TokenDisc } from './kit';

interface PlayerCardProps {
  player: Player;
  isActive: boolean;
  index: number;
  /**
   * tag : petit, pion au-dessus de l'étiquette (adversaires sur téléphone) ;
   * row : pion à gauche de l'étiquette (ordinateur) ;
   * me : le joueur local, en grand.
   */
  variant: 'tag' | 'row' | 'me';
  /** Part du temps de jeu restante (0 à 1), ou null. */
  timeLeft?: number | null;
}

/** Étiquette d'un joueur : pion, nom sur sa couleur, argent sur papier. */
export const PlayerCard = React.memo(({ player, isActive, index, variant, timeLeft = null }: PlayerCardProps) => {
  const { isBankrupt } = player;
  const active = isActive && !isBankrupt;
  const openProperties = useGameStore(s => s.setSelectedPlayerIdForProps);
  const ownedCount = useGameStore(s => Object.values(s.board).filter(r => r.ownerId === player.id).length);
  const isTag = variant === 'tag';

  // Montant gagné ou perdu, affiché brièvement
  const previousBalance = useRef(player.balance);
  const [delta, setDelta] = useState<{ amount: number; key: number } | null>(null);
  useEffect(() => {
    const amount = player.balance - previousBalance.current;
    previousBalance.current = player.balance;
    if (amount === 0 || isBankrupt) return;
    setDelta({ amount, key: Date.now() });
    const timer = setTimeout(() => setDelta(null), 1500);
    return () => clearTimeout(timer);
  }, [player.balance, isBankrupt]);

  const status = isBankrupt ? null
    : player.inJail ? 'handcuffs'
    : player.consecutiveTimeouts > 0 ? 'alarm'
    : null;
  // Petite étiquette : le montant seul, l'unité est la même partout
  const money = isBankrupt ? 'Faillite'
    : isTag ? formatCurrency(player.balance).replace(/\sAR$/, '')
    : formatCurrency(player.balance);

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => openProperties(player.id)}
      accessibilityRole="button"
      accessibilityLabel={`Biens de ${player.name}`}
      style={[isTag ? styles.tag : styles.row, isBankrupt && styles.bankrupt]}
    >
      <View style={[isTag ? styles.discAbove : styles.discBeside, active && styles.discActive]}>
        <TokenDisc avatar={player.avatar} isBot={player.isBot} color={playerColor(index)} size={isTag ? 38 : variant === 'me' ? 60 : 54} out={isBankrupt} />
      </View>

      <View style={[isTag ? styles.slip : styles.slipWide, active && styles.slipActive]}>
        <View style={[styles.nameStrip, { backgroundColor: playerColor(index) }, !isTag && styles.nameStripWide]}>
          <Text style={[isTag ? styles.name : styles.nameWide, { color: playerTextColor(index) }]} numberOfLines={1}>{player.name}</Text>
        </View>
        <Text style={[isTag ? styles.money : styles.moneyWide, isBankrupt && styles.moneyOut]} numberOfLines={1}>{money}</Text>
        {variant === 'row' && !isBankrupt && (
          <Text style={styles.owned}>{ownedCount} titre{ownedCount > 1 ? 's' : ''}</Text>
        )}
        {active && timeLeft !== null && (
          <View style={styles.timerTrack}>
            <View style={[styles.timerFill, { width: `${timeLeft * 100}%` }, timeLeft < 0.35 && styles.timerLow]} />
          </View>
        )}
      </View>

      {status && (
        <View style={styles.status}><Icon name={status} size={13} color={COLORS.onColor} /></View>
      )}

      {delta && (
        <Animated.View
          key={delta.key}
          entering={FadeInDown.duration(220)}
          exiting={FadeOutUp.duration(300)}
          style={[styles.delta, variant === 'me' && styles.deltaAbove, { backgroundColor: delta.amount > 0 ? COLORS.green : COLORS.ink }]}
          pointerEvents="none"
        >
          <Text style={styles.deltaText}>
            {delta.amount > 0 ? '+' : '−'}{formatCurrency(Math.abs(delta.amount))}
          </Text>
        </Animated.View>
      )}
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  tag: { flex: 1, maxWidth: 74, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  bankrupt: { opacity: 0.6 },

  discAbove: { zIndex: 1, marginBottom: -9, borderRadius: 24, padding: 2 },
  discBeside: { zIndex: 1, marginRight: -14, borderRadius: 40, padding: 2 },
  discActive: { backgroundColor: COLORS.yellow },

  slip: { alignSelf: 'stretch', backgroundColor: COLORS.paper, borderRadius: 3, overflow: 'hidden', ...LIFT },
  slipWide: { flex: 1, backgroundColor: COLORS.paper, borderRadius: 3, overflow: 'hidden', ...LIFT },
  slipActive: { borderWidth: 2, borderColor: COLORS.yellow },
  nameStrip: { paddingTop: 8, paddingHorizontal: 3 },
  nameStripWide: { paddingTop: 2, paddingBottom: 2, paddingLeft: 20 },
  name: { fontSize: 13, lineHeight: 15, fontFamily: FONTS.bold, textAlign: 'center' },
  nameWide: { fontSize: 17, lineHeight: 20, fontFamily: FONTS.bold },
  money: { color: COLORS.ink, fontSize: 18, lineHeight: 21, fontFamily: FONTS.bold, textAlign: 'center' },
  moneyWide: { color: COLORS.ink, fontSize: 24, lineHeight: 28, fontFamily: FONTS.bold, paddingLeft: 20, paddingRight: 8 },
  moneyOut: { color: COLORS.red, fontSize: 15 },
  owned: { position: 'absolute', right: 8, bottom: 5, color: COLORS.inkSoft, fontSize: 15, fontFamily: FONTS.regular },

  timerTrack: { height: 4, backgroundColor: COLORS.line },
  timerFill: { height: '100%', backgroundColor: COLORS.green },
  timerLow: { backgroundColor: COLORS.red },

  status: {
    position: 'absolute', zIndex: 2, top: 0, right: 2, width: 20, height: 20, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.ink,
  },
  delta: { position: 'absolute', zIndex: 3, top: '88%', alignSelf: 'center', right: 0, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 3 },
  deltaAbove: { top: -16 },
  deltaText: { color: COLORS.onColor, fontSize: 16, fontFamily: FONTS.bold },
});
