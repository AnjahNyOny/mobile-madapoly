import React, { useEffect, useRef, useCallback } from 'react';
import { StyleSheet, View, Text, Image } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  withSequence,
  runOnJS,
  Easing,
} from 'react-native-reanimated';
import { TOKEN_IMAGES } from '../../constants/tokens';
import { playerColor, playerTextColor } from '../../constants/players';
import { speedFactor } from '../../utils/gameSpeed';
import { useGameStore } from '../../store/useGameStore';
import { getTileCenter } from '../../utils/mathHelpers';
import { COLORS } from '../../styles/theme';
import { CameraController } from '../../utils/CameraController';
import { playSound } from '../../utils/soundEffects';

// Helpers appelés depuis les callbacks Reanimated (doivent être stables)
const playReboundSound = () => playSound('rebound2');
const playLastReboundSound = () => playSound('last-rebound');
const playDepartSound = () => playSound('depart');

// ─── CONFIGURATION ───
const TOKEN_SIZE = 28;
// Durées à vitesse normale, multipliées par speedFactor()
const PRE_MOVE = 750;          // laisse les dés s'arrêter (DICE_ROLL_MS) et le total se lire
const PRE_MOVE_CARD = 2200;    // laisse le temps de lire la carte qui déplace le pion
const STEP = 230;              // par case
const STEP_EASING = Easing.out(Easing.quad);
const FINAL_SPRING = { damping: 8, stiffness: 160, mass: 0.6 }; // bouncy landing
const LEVITATE = 600;          // vol direct (carte, prison)
const MAX_ANIMATED_STEPS = 12; // beyond this, levitate directly (avoid very long animations)

// ─── PLAYER TOKEN COMPONENT ───
interface PlayerTokenProps {
  playerId: string;
  playerName: string;
  avatar: string;
  isBot: boolean;
  position: number;
  playerIndex: number;
  isCurrentPlayer: boolean;
  playerCount: number;
}

// Build the step-by-step path from oldPos to newPos (wrapping around 40 tiles)
function buildPath(from: number, to: number): number[] {
  if (from === to) return [];
  const path: number[] = [];
  let cur = from;
  while (cur !== to) {
    cur = (cur + 1) % 40;
    path.push(cur);
  }
  return path;
}

const PlayerToken = React.memo(({ 
  playerId,
  playerName,
  avatar,
  isBot,
  position,
  playerIndex, 
  isCurrentPlayer,
  playerCount,
}: PlayerTokenProps) => {
  const turnPhase = useGameStore((s) => s.turnPhase);
  const endAnimation = useGameStore((s) => s.endAnimation);

  // Track the last position we animated/snapped to
  const lastPosition = useRef(position);
  const animationTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Small offset so multiple tokens on the same tile don't overlap
  const cols = playerCount > 4 ? 3 : 2;
  const spread = ((cols - 1) * 16) / 2;
  const offsetX = (playerIndex % cols) * 16 - spread;
  const offsetY = Math.floor(playerIndex / cols) * 16 - spread;

  // Initial position
  const initialCenter = getTileCenter(position);
  const animX = useSharedValue(initialCenter.x + offsetX);
  const animY = useSharedValue(initialCenter.y + offsetY);
  const animScale = useSharedValue(1);

  // Guard against double endAnimation call (withSpring callback + safety timeout)
  const animationEnded = useRef(false);
  const onAnimationEnd = useCallback(() => {
    if (animationEnded.current) return;
    animationEnded.current = true;
    if (animationTimeout.current) {
      clearTimeout(animationTimeout.current);
      animationTimeout.current = null;
    }
    endAnimation();
  }, [endAnimation]);

  useEffect(() => {
    if (lastPosition.current === position) return;

    const prevPos = lastPosition.current;
    lastPosition.current = position;

    const newCenter = getTileCenter(position);
    const targetX = newCenter.x + offsetX;
    const targetY = newCenter.y + offsetY;

    animationEnded.current = false;

    if (animationTimeout.current) {
      clearTimeout(animationTimeout.current);
      animationTimeout.current = null;
    }

    if (!isCurrentPlayer || turnPhase !== 'ANIMATING_MOVEMENT') {
      // ── VOL DIRECT (prison, resynchronisation) : ne bloque pas la partie ──
      const fly = { duration: LEVITATE * speedFactor(), easing: Easing.inOut(Easing.quad) };
      animX.value = withTiming(targetX, fly);
      animY.value = withTiming(targetY, fly);
      return;
    }

    const speed = speedFactor();
    const drewCard = useGameStore.getState().lastEvent?.type === 'card';
    const PRE_MOVE_DELAY = (drewCard ? PRE_MOVE_CARD : PRE_MOVE) * speed;
    const STEP_DURATION = STEP * speed;
    const LEVITATE_DURATION = LEVITATE * speed;

    const path = buildPath(prevPos, position);

    if (path.length === 0 || path.length > MAX_ANIMATED_STEPS) {
      // ── TELEPORT / LEVITATION ARC ──
      const midY = Math.min(animY.value, targetY) - 60;
      // Pan camera after delay to destination
      const panToTarget = () => CameraController.panTo(position);
      animScale.value = withSequence(
        withTiming(1, { duration: PRE_MOVE_DELAY }),
        withTiming(1.35, { duration: LEVITATE_DURATION * 0.4, easing: Easing.out(Easing.quad) }),
        withTiming(1, { duration: LEVITATE_DURATION * 0.6, easing: Easing.in(Easing.quad) }),
      );
      animX.value = withSequence(
        withTiming(animX.value, { duration: PRE_MOVE_DELAY }, () => { runOnJS(panToTarget)(); }),
        withTiming(targetX, { duration: LEVITATE_DURATION, easing: Easing.inOut(Easing.quad) }),
      );
      animY.value = withSequence(
        withTiming(animY.value, { duration: PRE_MOVE_DELAY }),
        withTiming(midY, { duration: LEVITATE_DURATION * 0.45, easing: Easing.out(Easing.quad) }),
        withTiming(targetY, { duration: LEVITATE_DURATION * 0.55, easing: Easing.in(Easing.cubic) }, () => {
          runOnJS(onAnimationEnd)();
        }),
      );
      animationTimeout.current = setTimeout(onAnimationEnd, PRE_MOVE_DELAY + LEVITATE_DURATION + 600);
      return;
    }

    // ── CASE PAR CASE avec rebond ──
    // Chain withSpring per step, call endAnimation on last step
    const stepTargets = path.map(idx => {
      const c = getTileCenter(idx);
      return { x: c.x + offsetX, y: c.y + offsetY };
    });

    // Build per-step camera pan callbacks
    const panFns = path.map(stepPos => () => CameraController.panTo(stepPos));

    // Scale: hold during delay, then bounce on last step
    animScale.value = withSequence(
      withTiming(1, { duration: PRE_MOVE_DELAY + (stepTargets.length - 1) * STEP_DURATION }),
      withTiming(1.25, { duration: STEP_DURATION * 0.3 }),
      withSpring(1, { damping: 7, stiffness: 250 }),
    );

    // X: pause then step-by-step, pan camera on each step via callback
    const xSeq = [
      withTiming(animX.value, { duration: PRE_MOVE_DELAY }),
      ...stepTargets.map((t, i) => {
        const isLast = i === stepTargets.length - 1;
        const isGoTile = path[i] === 0;
        return withTiming(t.x, { duration: STEP_DURATION, easing: STEP_EASING }, () => {
          runOnJS(panFns[i])();
          runOnJS(isLast ? playLastReboundSound : playReboundSound)();
          if (isGoTile) {
            runOnJS(playDepartSound)();
          }
        });
      }),
    ];
    animX.value = withSequence(...xSeq);

    // Y: pause then step-by-step, withSpring on last for bounce landing
    const ySeq = [
      withTiming(animY.value, { duration: PRE_MOVE_DELAY }),
      ...stepTargets.map((t, i) => {
        const isLast = i === stepTargets.length - 1;
        if (isLast) {
          return withSpring(t.y, FINAL_SPRING, () => { runOnJS(onAnimationEnd)(); });
        }
        return withTiming(t.y, { duration: STEP_DURATION, easing: STEP_EASING });
      }),
    ];
    animY.value = withSequence(...ySeq);

    // Safety fallback
    const totalMs = PRE_MOVE_DELAY + stepTargets.length * STEP_DURATION + 600;
    animationTimeout.current = setTimeout(onAnimationEnd, totalMs);

  }, [position, turnPhase, isCurrentPlayer]);

  // Animated style — only transforms, no layout changes (GPU-accelerated)
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: animX.value - TOKEN_SIZE / 2 },
      { translateY: animY.value - TOKEN_SIZE / 2 },
      { scale: animScale.value },
    ],
  }));

  const color = playerColor(playerIndex);
  const tokenImg = TOKEN_IMAGES[avatar];

  return (
    <Animated.View style={[styles.token, isCurrentPlayer && styles.tokenActive, animatedStyle]}>
      {/* Outer glow for active player */}
      {isCurrentPlayer && <View style={[styles.activeGlow, { borderColor: color }]} />}
      
      {/* Token body */}
      <View style={[styles.tokenBody, { backgroundColor: color }]}>
        {tokenImg ? (
          <Image source={tokenImg} style={styles.tokenImg} />
        ) : (
          <Text style={styles.tokenEmoji}>{avatar || (isBot ? '🤖' : '👤')}</Text>
        )}
      </View>

      {/* Player initial label */}
      <View style={[styles.tokenLabel, { backgroundColor: color }]}>
        <Text style={[styles.tokenLabelText, { color: playerTextColor(playerIndex) }]}>
          {playerName ? playerName.charAt(0).toUpperCase() : '?'}
        </Text>
      </View>
    </Animated.View>
  );
});

// ─── TOKEN LAYER ───
export const TokenLayer = () => {
  const players = useGameStore((s) => s.players);
  const currentPlayerIndex = useGameStore((s) => s.currentPlayerIndex);

  if (players.length === 0) return null;

  return (
    <View style={styles.container} pointerEvents="none">
      {players.map((player, index) => !player.isBankrupt && (
        <PlayerToken
          key={player.id}
          playerId={player.id}
          playerName={player.name}
          avatar={player.avatar}
          isBot={player.isBot}
          position={player.position}
          playerIndex={index}
          isCurrentPlayer={index === currentPlayerIndex}
          playerCount={players.length}
        />
      ))}
    </View>
  );
};

// ─── STYLES ───
const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
  },
  token: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: TOKEN_SIZE,
    height: TOKEN_SIZE + 10, // Extra space for label
    alignItems: 'center',
    zIndex: 50,
  },
  tokenActive: {
    zIndex: 60,
  },
  activeGlow: {
    position: 'absolute',
    top: -4,
    left: -4,
    width: TOKEN_SIZE + 8,
    height: TOKEN_SIZE + 8,
    borderRadius: (TOKEN_SIZE + 8) / 2,
    borderWidth: 2,
    opacity: 0.7,
  },
  tokenBody: {
    width: TOKEN_SIZE,
    height: TOKEN_SIZE,
    borderRadius: TOKEN_SIZE / 2,
    justifyContent: 'center',
    alignItems: 'center',
    // 3D-style shadow
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 8,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  tokenEmoji: {
    fontSize: 14,
  },
  tokenImg: {
    width: TOKEN_SIZE - 6,
    height: TOKEN_SIZE - 6,
    resizeMode: 'contain',
  },
  tokenLabel: {
    marginTop: 1,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    minWidth: 14,
    alignItems: 'center',
  },
  tokenLabelText: {
    color: '#FFFFFF',
    fontSize: 7,
    fontFamily: 'Inter_700Bold',
  },
});
