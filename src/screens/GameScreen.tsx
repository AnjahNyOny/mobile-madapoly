import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useFrameCallback,
  runOnJS,
  SharedValue,
} from 'react-native-reanimated';
import { useGameStore } from '../store/useGameStore';
import { BOARD_SIZE } from '../utils/mathHelpers';
import { NetworkManager } from '../network/NetworkManager';
import { handleGamePacket } from '../network/gameMessages';

import { BoardLayer } from '../components/board/BoardLayer';
import { TokenLayer } from '../components/board/TokenLayer';
import { HUDLayer } from '../components/ui/HUDLayer';
import { Icon } from '../components/ui/Icon';
import { useBotLogic } from '../hooks/useBotLogic';
import { useGameLayout } from '../hooks/useGameLayout';
import { useGameSounds } from '../hooks/useGameSounds';
import { useGameHaptics } from '../hooks/useGameHaptics';
import { usePauseInBackground } from '../hooks/useSoloPause';
import { cameraFocus } from '../utils/camera';
import { COLORS } from '../styles/theme';

const HALF_BOARD = BOARD_SIZE / 2;
/** Table visible autour du plateau. */
const TABLE_PADDING = BOARD_SIZE * 0.45;
const TOTAL_SIZE = BOARD_SIZE + TABLE_PADDING * 2;
const MAX_ZOOM = 1.7;
/** Part du chemin centre → pion parcourue par la caméra : montre moins de table au bord. */
const LEAN_X = 0.88;
const LEAN_Y = 0.7;

// Réactivité de la caméra (ressort amorti, sans rebond)
const OMEGA_MOVE = 13;  // pendant le déplacement d'un pion
const OMEGA_CUT = 6;    // passage d'un joueur à l'autre

/** Ce que fait la caméra. */
const OVERVIEW = 0;  // tout le plateau, immobile
const FOLLOW = 1;    // suit le pion actif
const FREE = 2;      // déplacée à la main

/** Avance `value` vers `target` comme un ressort amorti. */
const spring = (value: SharedValue<number>, velocity: SharedValue<number>, target: number, omega: number, dt: number) => {
  'worklet';
  const gap = target - value.value;
  if (Math.abs(gap) < 0.0005 && Math.abs(velocity.value) < 0.001) return;
  velocity.value += (omega * omega * gap - 2 * omega * velocity.value) * dt;
  value.value += velocity.value * dt;
};

export const GameScreen = () => {
  const turnPhase = useGameStore((s) => s.turnPhase);
  const currentPlayerIndex = useGameStore((s) => s.currentPlayerIndex);
  const isSpectator = useGameStore((s) => s.networkRole) === 'spectator';

  useBotLogic();
  useGameSounds();
  useGameHaptics();
  usePauseInBackground();

  useEffect(() => {
    NetworkManager.onMessage(handleGamePacket);
  }, []);

  // ── Caméra ──
  const { view, isWide } = useGameLayout();
  const fitZoom = (Math.min(view.width, view.height) * 0.94) / (BOARD_SIZE + 24);
  const defaultMode = isWide ? OVERVIEW : FOLLOW;

  const mode = useSharedValue(defaultMode);
  const followZoom = useSharedValue(1); // zoom choisi par le joueur pour le suivi
  // Point du plateau au centre de la vue, et zoom
  const camX = useSharedValue(HALF_BOARD);
  const camY = useSharedValue(HALF_BOARD);
  const zoom = useSharedValue(fitZoom);
  const velX = useSharedValue(0);
  const velY = useSharedValue(0);
  const velZoom = useSharedValue(0);
  const omega = useSharedValue(OMEGA_CUT);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);
  const savedZoom = useSharedValue(1);
  const [isOverview, setIsOverview] = useState(isWide);

  useFrameCallback(({ timeSincePreviousFrame }) => {
    if (mode.value === FREE) return;
    const dt = Math.min(0.033, (timeSincePreviousFrame ?? 16) / 1000);
    const follow = mode.value === FOLLOW ? 1 : 0;
    spring(camX, velX, HALF_BOARD + (cameraFocus.x.value - HALF_BOARD) * LEAN_X * follow, omega.value, dt);
    spring(camY, velY, HALF_BOARD + (cameraFocus.y.value - HALF_BOARD) * LEAN_Y * follow, omega.value, dt);
    spring(zoom, velZoom, mode.value === FOLLOW ? followZoom.value : fitZoom, OMEGA_CUT, dt);
  });

  const setMode = (next: number) => {
    mode.value = next;
    setIsOverview(next === OVERVIEW);
  };

  const toggleOverview = () => {
    followZoom.value = 1;
    setMode(isOverview ? FOLLOW : OVERVIEW);
  };

  // Une exploration à la main s'arrête dès que le jeu avance
  useEffect(() => {
    omega.value = turnPhase === 'ANIMATING_MOVEMENT' ? OMEGA_MOVE : OMEGA_CUT;
    if (mode.value === FREE && turnPhase === 'ANIMATING_MOVEMENT') mode.value = FOLLOW;
  }, [turnPhase]);
  useEffect(() => {
    if (mode.value === FREE) mode.value = FOLLOW;
  }, [currentPlayerIndex]);

  const release = () => {
    'worklet';
    mode.value = FREE;
    velX.value = 0;
    velY.value = 0;
    velZoom.value = 0;
  };

  const boardGesture = useMemo(() => {
    const clampZoom = (z: number) => {
      'worklet';
      return Math.min(MAX_ZOOM, Math.max(fitZoom, z));
    };
    const settleZoom = () => {
      'worklet';
      const wide = zoom.value < fitZoom * 1.1;
      if (wide) mode.value = OVERVIEW;
      else followZoom.value = zoom.value;
      runOnJS(setIsOverview)(wide);
    };
    const pan = Gesture.Pan()
      .minDistance(8)
      .onStart(() => {
        'worklet';
        if (mode.value === OVERVIEW) return;
        release();
        savedX.value = camX.value;
        savedY.value = camY.value;
      })
      .onUpdate((e) => {
        'worklet';
        if (mode.value !== FREE) return;
        camX.value = Math.min(BOARD_SIZE, Math.max(0, savedX.value - e.translationX / zoom.value));
        camY.value = Math.min(BOARD_SIZE, Math.max(0, savedY.value - e.translationY / zoom.value));
      });
    const pinch = Gesture.Pinch()
      .onStart(() => {
        'worklet';
        release();
        savedZoom.value = zoom.value;
      })
      .onUpdate((e) => {
        'worklet';
        zoom.value = clampZoom(savedZoom.value * e.scale);
      })
      .onEnd(settleZoom);
    return Gesture.Simultaneous(pan, pinch);
  }, [fitZoom]);

  // Molette de la souris
  const containerRef = useRef<View>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = containerRef.current as unknown as HTMLElement;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const next = Math.min(MAX_ZOOM, Math.max(fitZoom, zoom.value * Math.exp(-e.deltaY * 0.0012)));
      const wide = next < fitZoom * 1.03;
      if (wide) mode.value = OVERVIEW;
      else {
        release();
        // Garde sous le curseur le point visé
        const dx = e.clientX - node.getBoundingClientRect().left - view.centerX;
        const dy = e.clientY - node.getBoundingClientRect().top - view.centerY;
        camX.value += dx / zoom.value - dx / next;
        camY.value += dy / zoom.value - dy / next;
        zoom.value = next;
        followZoom.value = next;
      }
      setIsOverview(wide);
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [fitZoom, view.centerX, view.centerY]);

  const boardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: view.centerX - TOTAL_SIZE / 2 - (camX.value - HALF_BOARD) * zoom.value },
      { translateY: view.centerY - TOTAL_SIZE / 2 - (camY.value - HALF_BOARD) * zoom.value },
      { scale: zoom.value },
    ],
  }), [view.centerX, view.centerY]);

  return (
    <View style={styles.container} ref={containerRef}>
      <GestureDetector gesture={boardGesture}>
        <View style={StyleSheet.absoluteFill} collapsable={false}>
          <Animated.View style={[styles.boardWrapper, boardStyle]}>
            <TableMotif />
            <View style={styles.boardInner}>
              <BoardLayer />
              <TokenLayer />
            </View>
          </Animated.View>
        </View>
      </GestureDetector>

      {isSpectator ? (
        <>
          <View style={styles.spectatorBanner}>
            <Icon name="eye" size={18} color={COLORS.gold} />
            <Text style={styles.spectatorBannerText}>Mode spectateur</Text>
          </View>
          <TouchableOpacity style={styles.overviewButton} onPress={toggleOverview} activeOpacity={0.8} accessibilityRole="button">
            <Icon name={isOverview ? 'magnify-plus' : 'map'} size={22} />
          </TouchableOpacity>
        </>
      ) : (
        <HUDLayer isOverview={isOverview} onToggleOverview={toggleOverview} />
      )}
    </View>
  );
};

/** Losanges emboîtés gravés dans la table, comme sur les boiseries zafimaniry. */
const TableMotif = React.memo(() => {
  const cells = 6;
  const step = TOTAL_SIZE / cells;
  return (
    <View style={StyleSheet.absoluteFill}>
      {Array.from({ length: cells * cells }, (_, i) => (
        <View
          key={i}
          style={[styles.motif, {
            left: (i % cells) * step + step * 0.2,
            top: Math.floor(i / cells) * step + step * 0.2,
            width: step * 0.6,
            height: step * 0.6,
          }]}
        >
          <View style={styles.motifInner} />
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.table,
    overflow: 'hidden',
  },
  boardWrapper: {
    width: TOTAL_SIZE,
    height: TOTAL_SIZE,
    position: 'absolute',
  },
  boardInner: {
    position: 'absolute',
    top: TABLE_PADDING,
    left: TABLE_PADDING,
    width: BOARD_SIZE,
    height: BOARD_SIZE,
  },
  motif: {
    position: 'absolute',
    padding: '16%',
    borderWidth: 5,
    borderColor: COLORS.tableMotif,
    transform: [{ rotate: '45deg' }],
  },
  motifInner: {
    flex: 1,
    borderWidth: 5,
    borderColor: COLORS.tableMotif,
  },
  overviewButton: {
    position: 'absolute',
    top: 60,
    right: 12,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  spectatorBanner: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  spectatorBannerText: {
    color: COLORS.white,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
});
