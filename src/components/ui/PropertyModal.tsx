import { Icon } from './Icon';
import React, { useEffect } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Dimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  Easing,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { useGameStore } from '../../store/useGameStore';
import { STATIC_BOARD, COLOR_GROUPS } from '../../constants';
import { calculateRent } from '../../utils/rentCalculator';
import { formatCurrency } from '../../utils/mathHelpers';
import { COLORS, SPACING, BORDER_RADIUS } from '../../styles/theme';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');
const TIMER_SECONDS = 15;

// Icons per property type
const TYPE_LABELS: Record<string, { icon: string; label: string }> = {
  property: { icon: 'home-group', label: 'Propriété' },
  railroad: { icon: 'train', label: 'Gare' },
  utility: { icon: 'lightning-bolt', label: 'Service Public' },
};

/**
 * PropertyModal — Premium purchase decision modal.
 * Appears when a human player lands on an unowned purchasable tile.
 * Features: animated slide-up, property card, countdown timer, buy/skip buttons.
 */
export const PropertyModal = () => {
  const players = useGameStore((s) => s.players);
  const currentPlayerIndex = useGameStore((s) => s.currentPlayerIndex);
  const turnPhase = useGameStore((s) => s.turnPhase);
  const buyProperty = useGameStore((s) => s.buyProperty);
  const skipPurchase = useGameStore((s) => s.skipPurchase);
  const localPlayerId = useGameStore((s) => s.localPlayerId);
  const networkRole = useGameStore((s) => s.networkRole);
  const connectedClients = useGameStore((s) => s.connectedClients);
  const turnTimeRemaining = useGameStore((s) => s.turnTimeRemaining);

  const board = useGameStore((s) => s.board);

  const currentPlayer = players[currentPlayerIndex];
  // Host/local controls all non-bot players; client only controls their own assigned player
  const isHostOrLocal = networkRole === 'host' || networkRole === 'local';
  const isRemoteClientPlayer = connectedClients.some(c => c.playerId === currentPlayer?.id);
  const isLocalPlayer = isHostOrLocal
    ? !currentPlayer?.isBot && !isRemoteClientPlayer
    : currentPlayer?.id === localPlayerId;
  const isVisible = turnPhase === 'WAITING_FOR_DECISION' && currentPlayer && !currentPlayer.isBot && isLocalPlayer;
  const space = currentPlayer ? STATIC_BOARD[currentPlayer.position] : null;
  const shouldShow = isVisible && space;

  // ── Animation shared values ──
  const slideProgress = useSharedValue(0); // 0 = hidden, 1 = visible
  
  useEffect(() => {
    if (shouldShow) {
      // Animate modal in
      slideProgress.value = withSpring(1, { damping: 18, stiffness: 140, mass: 0.8 });
    } else {
      // Animate modal out
      slideProgress.value = withTiming(0, { duration: 200, easing: Easing.in(Easing.ease) });
    }
  }, [shouldShow]);

  // ── Animated styles ──
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(slideProgress.value, [0, 1], [0, 1], Extrapolation.CLAMP),
    pointerEvents: slideProgress.value > 0.1 ? 'auto' as const : 'none' as const,
  }));

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(slideProgress.value, [0, 1], [SCREEN_HEIGHT * 0.5, 0], Extrapolation.CLAMP) },
      { scale: interpolate(slideProgress.value, [0, 0.5, 1], [0.8, 0.95, 1], Extrapolation.CLAMP) },
    ],
    opacity: interpolate(slideProgress.value, [0, 0.3, 1], [0, 1, 1], Extrapolation.CLAMP),
  }));

  // Démonté quand il est fermé : hors écran, il restait atteignable au clavier
  if (!shouldShow) return null;

  // Ce que l'achat rapporte : c'est l'information utile pour décider
  const boardAfter = { ...board, [space.id]: { id: space.id, ownerId: currentPlayer.id, houseCount: 0 } };
  const rentLabel = space.type === 'utility'
    ? `${calculateRent(space, currentPlayer.id, 0, boardAfter, [1, 0])} × les dés`
    : formatCurrency(calculateRent(space, currentPlayer.id, 0, boardAfter, null));
  const group = space.color ? COLOR_GROUPS[space.color] : null;
  const ownedAfter = group?.filter(id => boardAfter[id]?.ownerId === currentPlayer.id).length ?? 0;
  const rival = group && players.find(p =>
    p.id !== currentPlayer.id && group.every(id => id === space.id || board[id]?.ownerId === p.id));

  const typeInfo = TYPE_LABELS[space.type] || { icon: 'home', label: 'Propriété' };
  const timeLeft = turnTimeRemaining !== null ? Math.ceil(turnTimeRemaining / 1000) : TIMER_SECONDS;
  const timerPercent = (timeLeft / TIMER_SECONDS) * 100;
  const timerColor = timeLeft <= 5 ? '#E10214' : timeLeft <= 10 ? '#EB8A13' : '#1FB25A';
  const balanceAfter = (currentPlayer?.balance || 0) - (space.price || 0);

  return (
    <>
      {/* ── Backdrop ── */}
      <Animated.View style={[styles.backdrop, backdropStyle]} />

      {/* ── Modal Card ── */}
      <Animated.View style={[styles.modalWrapper, cardStyle]} pointerEvents={shouldShow ? 'auto' : 'none'}>
        <View style={styles.card}>
          {/* Color strip header */}
          {space.color && (
            <View style={[styles.colorStrip, { backgroundColor: space.color }]} />
          )}
          {!space.color && (
            <View style={[styles.colorStrip, { backgroundColor: '#666' }]} />
          )}

          {/* Type badge */}
          <View style={styles.typeBadge}>
            <Icon name={typeInfo.icon} style={styles.typeBadgeIcon} />
            <Text style={styles.typeBadgeLabel}>{typeInfo.label}</Text>
          </View>

          {/* Property name */}
          <Text style={styles.propertyName}>{space.name}</Text>

          {/* Price */}
          <View style={styles.priceContainer}>
            <Text style={styles.priceLabel}>Prix d'achat</Text>
            <Text style={styles.priceValue}>{formatCurrency(space.price || 0)}</Text>
          </View>

          <Text style={styles.rentHint}>
            Loyer perçu : <Text style={styles.rentHintStrong}>{rentLabel}</Text>
            {group ? `   •   Groupe : ${ownedAfter}/${group.length}` : ''}
          </Text>
          {group && ownedAfter === group.length && (
            <Text style={[styles.tip, styles.tipGood]}><Icon name="star" size={14} color={COLORS.gold} /> Complète votre monopole !</Text>
          )}
          {rival && <Text style={[styles.tip, styles.tipWarn]}><Icon name="alert" size={14} color="#FF9F6B" /> Il ne manque que ce terrain à {rival.name}</Text>}

          {/* Balance info */}
          <View style={styles.balanceRow}>
            <View style={styles.balanceItem}>
              <Text style={styles.balanceLabel}>Votre solde</Text>
              <Text style={styles.balanceValue}>{formatCurrency(currentPlayer.balance)}</Text>
            </View>
            <View style={styles.balanceDivider} />
            <View style={styles.balanceItem}>
              <Text style={styles.balanceLabel}>Après achat</Text>
              <Text style={[
                styles.balanceValue, 
                { color: balanceAfter < 200 ? '#E10214' : COLORS.accent }
              ]}>
                {formatCurrency(balanceAfter)}
              </Text>
            </View>
          </View>

          {/* Timer bar */}
          <View style={styles.timerContainer}>
            <View style={styles.timerTrack}>
              <View style={[styles.timerFill, { width: `${timerPercent}%`, backgroundColor: timerColor }]} />
            </View>
            <Text style={[styles.timerText, { color: timerColor }]}>{timeLeft}s</Text>
          </View>

          {/* Action buttons */}
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={styles.buyButton}
              onPress={buyProperty}
              activeOpacity={0.85}
            >
              <Icon name="home" style={styles.buyButtonEmoji} />
              <Text style={styles.buyButtonText}>ACHETER</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.skipButton}
              onPress={() => skipPurchase()}
              activeOpacity={0.85}
              accessibilityLabel="Ne pas acheter et mettre aux enchères"
            >
              <Text style={styles.skipButtonText}>ENCHÈRES</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Animated.View>
    </>
  );
};

const styles = StyleSheet.create({
  rentHint: {
    color: '#DDBFA1',
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    marginBottom: 10,
  },
  rentHintStrong: { color: COLORS.white, fontFamily: 'Inter_700Bold' },
  tip: { fontSize: 13, fontFamily: 'Inter_700Bold', textAlign: 'center', marginBottom: 10, paddingHorizontal: 16 },
  tipGood: { color: COLORS.gold },
  tipWarn: { color: '#FF9F6B' },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    zIndex: 200,
  },
  modalWrapper: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 201,
    paddingHorizontal: 24,
  },
  card: {
    backgroundColor: '#341A14',
    borderRadius: 20,
    width: '100%',
    maxWidth: 380,
    overflow: 'hidden',
    // Premium shadow
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.5,
    shadowRadius: 24,
    elevation: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },

  // ── Color strip ──
  colorStrip: {
    height: 8,
    width: '100%',
  },

  // ── Type badge ──
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    marginTop: 16,
    gap: 6,
  },
  typeBadgeIcon: {
    fontSize: 14,
  },
  typeBadgeLabel: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    textTransform: 'uppercase',
    letterSpacing: 1,
  },

  // ── Property name ──
  propertyName: {
    color: COLORS.white,
    fontSize: 26,
    fontFamily: 'LilitaOne_400Regular',
    textAlign: 'center',
    marginTop: 12,
    paddingHorizontal: 20,
  },

  // ── Price ──
  priceContainer: {
    alignItems: 'center',
    marginTop: 16,
  },
  priceLabel: {
    color: 'rgba(255,240,215,0.62)',
    fontSize: 11,
    fontFamily: 'Inter_400Regular',
    textTransform: 'uppercase',
    letterSpacing: 1.5,
  },
  priceValue: {
    color: COLORS.accent,
    fontSize: 34,
    fontFamily: 'LilitaOne_400Regular',
    marginTop: 2,
  },

  // ── Balance ──
  balanceRow: {
    flexDirection: 'row',
    marginTop: 20,
    marginHorizontal: 20,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
  },
  balanceItem: {
    flex: 1,
    alignItems: 'center',
  },
  balanceDivider: {
    width: 1,
    height: 30,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  balanceLabel: {
    color: 'rgba(255,240,215,0.62)',
    fontSize: 10,
    fontFamily: 'Inter_400Regular',
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  balanceValue: {
    color: COLORS.white,
    fontSize: 16,
    fontFamily: 'Inter_700Bold',
    marginTop: 4,
  },

  // ── Timer ──
  timerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 20,
    marginTop: 16,
    gap: 10,
  },
  timerTrack: {
    flex: 1,
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 3,
  },
  timerText: {
    fontSize: 14,
    fontFamily: 'Inter_700Bold',
    minWidth: 30,
    textAlign: 'right',
  },

  // ── Buttons ──
  buttonRow: {
    flexDirection: 'row',
    padding: 20,
    gap: 12,
  },
  buyButton: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1FB25A',
    paddingVertical: 16,
    borderRadius: 14,
    gap: 8,
    // Glow
    shadowColor: '#1FB25A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 8,
  },
  buyButtonEmoji: {
    fontSize: 18,
  },
  buyButtonText: {
    color: COLORS.white,
    fontSize: 18,
    fontFamily: 'LilitaOne_400Regular',
    letterSpacing: 2,
  },
  skipButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    paddingVertical: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  skipButtonText: {
    color: 'rgba(255,240,215,0.62)',
    fontSize: 14,
    fontFamily: 'Inter_700Bold',
  },
});
