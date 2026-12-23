import React, { useEffect } from 'react';
import { StyleSheet, View, Text, Dimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  Easing,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { TURN_TIMEOUT_MS, useGameStore } from '../../store/useGameStore';
import { STATIC_BOARD, COLOR_GROUPS } from '../../constants';
import { calculateRent } from '../../utils/rentCalculator';
import { formatCurrency } from '../../utils/mathHelpers';
import { COLORS, FONTS, RADIUS } from '../../styles/theme';
import { DeedCard } from './DeedCard';
import { Button } from './kit';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

/** Achat d'un terrain libre : le titre est présenté au joueur, avec ses deux choix. */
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

  const timeLeft = turnTimeRemaining === null ? 1 : Math.min(1, turnTimeRemaining / TURN_TIMEOUT_MS);
  const balanceAfter = currentPlayer.balance - (space.price || 0);
  const completes = !!group && ownedAfter === group.length;

  return (
    <>
      <Animated.View style={[styles.backdrop, backdropStyle]} />
      <Animated.View style={[styles.wrapper, cardStyle]} pointerEvents="auto">
        <View style={styles.content}>
          <DeedCard space={space} />
          <View style={styles.note}>
            <Text style={styles.noteText}>
              Loyer perçu {rentLabel}{group ? `, couleur ${ownedAfter} sur ${group.length}` : ''}
            </Text>
            {completes && <Text style={[styles.noteText, styles.noteStrong]}>Ce titre complète votre couleur</Text>}
            {rival && <Text style={[styles.noteText, styles.noteWarn]}>Il ne manque que ce titre à {rival.name}</Text>}
            <Text style={styles.noteText}>Il vous restera <Text style={styles.noteStrong}>{formatCurrency(balanceAfter)}</Text></Text>
            <View style={styles.timer}>
              <View style={[styles.timerFill, { width: `${timeLeft * 100}%` }, timeLeft < 0.35 && styles.timerLow]} />
            </View>
          </View>
          <View style={styles.buttons}>
            <Button label="Enchères" onPress={() => skipPurchase()} style={styles.skip} accessibilityLabel="Ne pas acheter et mettre aux enchères" />
            <Button kind="primary" label="Acheter" onPress={buyProperty} style={styles.buy} />
          </View>
        </View>
      </Animated.View>
    </>
  );
};

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: COLORS.dim, zIndex: 200 },
  wrapper: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center', zIndex: 201, padding: 16 },
  content: { width: '100%', maxWidth: 290, gap: 8 },
  note: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 10, borderRadius: RADIUS, backgroundColor: COLORS.paperAlt },
  noteText: { color: COLORS.ink, fontSize: 17, lineHeight: 22, fontFamily: FONTS.regular, textAlign: 'center' },
  noteStrong: { color: COLORS.green, fontFamily: FONTS.bold },
  noteWarn: { color: COLORS.red, fontFamily: FONTS.bold },
  timer: { height: 5, marginTop: 6, backgroundColor: COLORS.line },
  timerFill: { height: '100%', backgroundColor: COLORS.green },
  timerLow: { backgroundColor: COLORS.red },
  buttons: { flexDirection: 'row', gap: 8 },
  skip: { flex: 1 },
  buy: { flex: 1.5 },
});
