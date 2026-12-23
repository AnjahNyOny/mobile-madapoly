import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Image } from 'react-native';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { TOKEN_IMAGES } from '../../constants/tokens';
import { playerColor, playerTextColor } from '../../constants/players';
import { formatCurrency } from '../../utils/mathHelpers';
import { useGameStore } from '../../store/useGameStore';
import { Player } from '../../types';
import { COLORS, FONTS } from '../../styles/theme';
import { Icon } from './Icon';

interface PlayerCardProps {
  player: Player;
  isActive: boolean;
  index: number;
  /** Panneau latéral : carte pleine largeur, avec le nombre de biens. */
  large?: boolean;
  /** Part du temps de jeu restante (0 à 1), ou null. */
  timeLeft?: number | null;
}

/** Joueur, argent et état. La carte du joueur actif prend sa couleur. */
export const PlayerCard = React.memo(({ player, isActive, index, large = false, timeLeft = null }: PlayerCardProps) => {
  const { isBankrupt } = player;
  const active = isActive && !isBankrupt;
  const openProperties = useGameStore(s => s.setSelectedPlayerIdForProps);
  const isMe = useGameStore(s => s.localPlayerId === player.id);
  const ownedCount = useGameStore(s => Object.values(s.board).filter(r => r.ownerId === player.id).length);
  const textColor = active ? playerTextColor(index) : COLORS.white;

  // Montant gagné ou perdu, affiché brièvement sur la carte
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
  // Petite carte : le montant seul, l'unité est la même partout
  const money = large ? formatCurrency(player.balance) : formatCurrency(player.balance).replace(/\sAR$/, '');

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => openProperties(player.id)}
      accessibilityRole="button"
      accessibilityLabel={`Biens de ${player.name}`}
      style={[
        styles.card,
        large ? styles.cardLarge : styles.cardFill,
        active && { backgroundColor: playerColor(index), borderColor: COLORS.white },
        isBankrupt && styles.cardBankrupt,
      ]}
    >
      <View style={[styles.avatar, large && styles.avatarLarge, { borderColor: active ? COLORS.white : playerColor(index) }]}>
        {isBankrupt ? <Icon name="skull" size={large ? 24 : 16} color={COLORS.ink} />
          : TOKEN_IMAGES[player.avatar]
            ? <Image source={TOKEN_IMAGES[player.avatar]} style={large ? styles.avatarImgLarge : styles.avatarImg} />
            : <Icon name={player.isBot ? 'robot' : 'account'} size={large ? 26 : 18} color={COLORS.ink} />}
      </View>

      <View style={styles.info}>
        <Text style={[styles.name, large && styles.nameLarge, { color: active ? textColor : COLORS.textSecondary }]} numberOfLines={1}>
          {isMe && !large ? 'Vous' : player.name}
        </Text>
        <Text style={[styles.balance, large && styles.balanceLarge, isBankrupt && styles.balanceBankrupt, { color: isBankrupt ? COLORS.danger : textColor }]} numberOfLines={1}>
          {isBankrupt ? 'Faillite' : money}
        </Text>
        {large && !isBankrupt && (
          <Text style={[styles.owned, { color: active ? textColor : COLORS.textSecondary }]}>
            {ownedCount} propriété{ownedCount > 1 ? 's' : ''}
          </Text>
        )}
      </View>

      {status && (
        <View style={styles.status}>
          <Icon name={status} size={12} color={COLORS.ink} />
        </View>
      )}

      {active && timeLeft !== null && (
        <View style={styles.timerTrack}>
          <View style={[styles.timerFill, { width: `${timeLeft * 100}%` }]} />
        </View>
      )}

      {delta && (
        <Animated.View
          key={delta.key}
          entering={FadeInDown.duration(220)}
          exiting={FadeOutUp.duration(300)}
          style={[styles.delta, delta.amount > 0 ? styles.deltaGain : styles.deltaLoss]}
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
  cardFill: { flex: 1 },
  card: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 5,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.surfaceBorder,
    backgroundColor: COLORS.surfaceAlt,
  },
  cardLarge: {
    minHeight: 76,
    gap: 12,
    paddingHorizontal: 12,
    borderRadius: 16,
  },
  cardBankrupt: { opacity: 0.55 },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.paper,
  },
  avatarLarge: { width: 48, height: 48, borderRadius: 24, borderWidth: 3 },
  avatarImg: { width: 21, height: 21, resizeMode: 'contain' },
  avatarImgLarge: { width: 34, height: 34, resizeMode: 'contain' },
  info: { flex: 1, minWidth: 0 },
  name: { fontSize: 11, fontFamily: 'Inter_600SemiBold' },
  nameLarge: { fontSize: 14 },
  balance: { fontSize: 16, fontFamily: FONTS.display },
  balanceLarge: { fontSize: 22 },
  balanceBankrupt: { fontSize: 13 },
  owned: { fontSize: 12, fontFamily: 'Inter_400Regular' },
  status: {
    position: 'absolute',
    top: -7,
    left: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.gold,
  },
  timerTrack: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 2,
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  timerFill: { height: '100%', backgroundColor: COLORS.gold },
  delta: {
    position: 'absolute',
    right: 4,
    bottom: -8,
    zIndex: 5,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  deltaGain: { backgroundColor: '#15803D' },
  deltaLoss: { backgroundColor: '#B91C1C' },
  deltaText: { color: COLORS.white, fontSize: 13, fontFamily: FONTS.display },
});
