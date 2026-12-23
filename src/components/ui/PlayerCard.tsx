import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Image } from 'react-native';
import { TOKEN_IMAGES } from '../../constants/tokens';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { playerColor } from '../../constants/players';
import { formatCurrency } from '../../utils/mathHelpers';
import { useGameStore } from '../../store/useGameStore';
import { Player } from '../../types';
import { COLORS, SPACING, BORDER_RADIUS } from '../../styles/theme';

interface PlayerCardProps {
  player: Player;
  isActive: boolean;
  index: number;
}

/**
 * PlayerCard displays a compact player info chip:
 * Name, Balance, and jail icon if applicable.
 * The active player's card is visually highlighted.
 */
export const PlayerCard = React.memo(({ player, isActive, index }: PlayerCardProps) => {
  const isBankrupt = player.isBankrupt;
  const setSelectedPlayerIdForProps = useGameStore(s => s.setSelectedPlayerIdForProps);
  const color = playerColor(index);

  // Montant gagné ou perdu, affiché brièvement au-dessus de la carte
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

  return (
    <TouchableOpacity 
      activeOpacity={0.8}
      onPress={() => setSelectedPlayerIdForProps(player.id)}
      style={[
        styles.card,
        isActive && !isBankrupt && [styles.cardActive, { borderColor: color }],
        isBankrupt && styles.cardBankrupt,
      ]}
    >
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

      {/* Player avatar circle */}
      <View style={[styles.avatar, { borderColor: color }]}>
        {isBankrupt ? (
          <Text style={styles.avatarText}>💀</Text>
        ) : TOKEN_IMAGES[player.avatar] ? (
          <Image source={TOKEN_IMAGES[player.avatar]} style={styles.avatarImg} />
        ) : (
          <Text style={styles.avatarText}>{player.avatar || (player.isBot ? '🤖' : '👤')}</Text>
        )}
      </View>

      {/* Player info */}
      <View style={styles.info}>
        <View style={styles.nameRow}>
          <Text style={[
            styles.name, 
            isActive && !isBankrupt && styles.nameActive,
            isBankrupt && styles.nameBankrupt,
          ]} numberOfLines={1}>
            {player.name}
          </Text>
          {player.inJail && !isBankrupt && (
            <Text style={styles.jailIcon}>🔒</Text>
          )}
          {player.consecutiveTimeouts > 0 && !isBankrupt && (
            <Text style={styles.timeoutIcon}>⏰{player.consecutiveTimeouts}</Text>
          )}
        </View>
        <Text style={[
          styles.balance, 
          isActive && !isBankrupt && styles.balanceActive,
          isBankrupt && styles.balanceBankrupt,
        ]}>
          {isBankrupt ? 'FAILLITE' : formatCurrency(player.balance)}
        </Text>
      </View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 30, 30, 0.85)',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: BORDER_RADIUS.lg,
    marginHorizontal: 4,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.08)',
    // Glassmorphism shadow
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
    position: 'relative',
  },
  cardActive: {
    backgroundColor: 'rgba(18, 18, 18, 0.96)',
    borderWidth: 2,
  },
  delta: {
    position: 'absolute',
    top: -14,
    right: 6,
    zIndex: 5,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  deltaGain: { backgroundColor: '#15803D' },
  deltaLoss: { backgroundColor: '#C81E1E' },
  deltaText: {
    color: COLORS.white,
    fontSize: 12,
    fontFamily: 'Inter_900Black',
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  avatarText: {
    fontSize: 16,
  },
  avatarImg: {
    width: 24,
    height: 24,
    resizeMode: 'contain',
  },
  info: {
    flexShrink: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  name: {
    color: '#C9C9DA',
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
  },
  nameActive: {
    color: COLORS.white,
    fontFamily: 'Inter_700Bold',
  },
  jailIcon: {
    fontSize: 10,
  },
  timeoutIcon: {
    fontSize: 10,
    color: '#ff9500', // Orange pour indiquer l'avertissement
  },
  balance: {
    color: '#C9C9DA',
    fontSize: 14,
    fontFamily: 'Inter_700Bold',
  },
  balanceActive: {
    color: COLORS.accent,
    fontFamily: 'Inter_900Black',
  },

  // ─── BANKRUPT STATE ───
  cardBankrupt: {
    opacity: 0.45,
    backgroundColor: 'rgba(60, 10, 10, 0.85)',
    borderColor: 'rgba(225, 2, 20, 0.3)',
  },
  nameBankrupt: {
    color: 'rgba(255,255,255,0.4)',
    textDecorationLine: 'line-through',
  },
  balanceBankrupt: {
    color: '#E10214',
    fontSize: 11,
    fontFamily: 'Inter_900Black',
    letterSpacing: 1,
  },
});
