import React, { useEffect, useCallback, useState } from 'react';
import { StyleSheet, View, Text, Dimensions, Platform, TouchableOpacity } from 'react-native';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
} from 'react-native-reanimated';
import { useGameStore } from '../store/useGameStore';
import { BOARD_SIZE, SCREEN_WIDTH, getTileCenter } from '../utils/mathHelpers';
import { NetworkManager } from '../network/NetworkManager';
import { handleGamePacket } from '../network/gameMessages';

import { BoardLayer } from '../components/board/BoardLayer';
import { TokenLayer } from '../components/board/TokenLayer';
import { HUDLayer } from '../components/ui/HUDLayer';
import { useBotLogic } from '../hooks/useBotLogic';
import { useGameSounds } from '../hooks/useGameSounds';
import { useGameHaptics } from '../hooks/useGameHaptics';
import { usePauseInBackground } from '../hooks/useSoloPause';
import { CameraController } from '../utils/CameraController';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

// Camera animation configuration
const SPRING_CONFIG = { damping: 18, stiffness: 90, mass: 1 };

// HUD bar heights (approximate) — used to offset camera center
const TOP_BAR_HEIGHT = Platform.OS === 'ios' ? 100 : 80;
// Barre du bas + cartes joueurs + dés
const BOTTOM_HUD_HEIGHT = Platform.OS === 'ios' ? 285 : 265;

// The "visible" center of the play area (between the HUD zones)
const VISIBLE_CENTER_Y = TOP_BAR_HEIGHT + (SCREEN_HEIGHT - TOP_BAR_HEIGHT - BOTTOM_HUD_HEIGHT) / 2;

// Extra decorative padding around the board (table surface)
const TABLE_PADDING = SCREEN_WIDTH;
const TOTAL_SIZE = BOARD_SIZE + TABLE_PADDING * 2;

// Translation qui place le centre du plateau au centre de la zone visible.
// L'échelle s'applique autour de ce même centre.
const HOME_X = SCREEN_WIDTH / 2 - TOTAL_SIZE / 2;
const HOME_Y = VISIBLE_CENTER_Y - TOTAL_SIZE / 2;

/** Zoom qui fait tenir tout le plateau dans la zone visible. */
const FIT_SCALE =
  Math.min(SCREEN_WIDTH, SCREEN_HEIGHT - TOP_BAR_HEIGHT - BOTTOM_HUD_HEIGHT) * 0.96 / BOARD_SIZE;
const MAX_SCALE = 1.6;

/** La caméra vise entre le pion et le centre, pour montrer le plateau plutôt que la table. */
const LOOK_AT = 0.76;

export const GameScreen = () => {
  // ── Zustand selectors (only what GameScreen needs) ──
  const turnPhase = useGameStore((s) => s.turnPhase);
  const players = useGameStore((s) => s.players);
  const currentPlayerIndex = useGameStore((s) => s.currentPlayerIndex);
  const networkRole = useGameStore((s) => s.networkRole);
  const isSpectator = networkRole === 'spectator';

  // ── Bot AI: all auto-play logic is handled by this hook ──
  useBotLogic();

  // ── Sound effects: reacts to game state changes (dice, rent, jail, depart) ──
  useGameSounds();
  useGameHaptics();
  usePauseInBackground();

  // ── Network message handler for all game messages ──
  useEffect(() => {
    NetworkManager.onMessage(handleGamePacket);
  }, []);

  // ─────────────────────────────────────────────────
  // CAMÉRA DYNAMIQUE : Shared values for board translation
  // ─────────────────────────────────────────────────
  const translateX = useSharedValue(HOME_X);
  const translateY = useSharedValue(HOME_Y);
  const scale = useSharedValue(1);
  // Saved values for gesture continuity
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);
  const savedScale = useSharedValue(1);
  const [isOverview, setIsOverview] = useState(false);

  /** Smoothly center the camera on a given board position index. */
  const centerOnPosition = useCallback((position: number) => {
    // Vue d'ensemble : tout est déjà visible, la caméra ne bouge pas
    if (scale.value < FIT_SCALE * 1.15) return;
    const center = getTileCenter(position);
    const zoom = scale.value * LOOK_AT;
    translateX.value = withSpring(HOME_X - (center.x - BOARD_SIZE / 2) * zoom, SPRING_CONFIG);
    translateY.value = withSpring(HOME_Y - (center.y - BOARD_SIZE / 2) * zoom, SPRING_CONFIG);
  }, []);

  const toggleOverview = () => {
    const next = !isOverview;
    setIsOverview(next);
    if (next) {
      scale.value = withSpring(FIT_SCALE, SPRING_CONFIG);
      translateX.value = withSpring(HOME_X, SPRING_CONFIG);
      translateY.value = withSpring(HOME_Y, SPRING_CONFIG);
      return;
    }
    const center = getTileCenter(players[currentPlayerIndex]?.position ?? 0);
    scale.value = withSpring(1, SPRING_CONFIG);
    translateX.value = withSpring(HOME_X - (center.x - BOARD_SIZE / 2) * LOOK_AT, SPRING_CONFIG);
    translateY.value = withSpring(HOME_Y - (center.y - BOARD_SIZE / 2) * LOOK_AT, SPRING_CONFIG);
  };

  // Glisser pour explorer. Le plateau ne peut pas sortir de l'écran.
  const panGesture = Gesture.Pan()
    .minDistance(8)
    .onStart(() => {
      'worklet';
      savedX.value = translateX.value;
      savedY.value = translateY.value;
    })
    .onUpdate((e) => {
      'worklet';
      const limit = (BOARD_SIZE / 2) * scale.value;
      translateX.value = Math.min(HOME_X + limit, Math.max(HOME_X - limit, savedX.value + e.translationX));
      translateY.value = Math.min(HOME_Y + limit, Math.max(HOME_Y - limit, savedY.value + e.translationY));
    });

  // Pincer pour zoomer autour du point regardé
  const pinchGesture = Gesture.Pinch()
    .onStart(() => {
      'worklet';
      savedScale.value = scale.value;
    })
    .onUpdate((e) => {
      'worklet';
      const next = Math.min(MAX_SCALE, Math.max(FIT_SCALE, savedScale.value * e.scale));
      const ratio = next / scale.value;
      translateX.value = HOME_X + (translateX.value - HOME_X) * ratio;
      translateY.value = HOME_Y + (translateY.value - HOME_Y) * ratio;
      scale.value = next;
    })
    .onEnd(() => {
      'worklet';
      runOnJS(setIsOverview)(scale.value < FIT_SCALE * 1.15);
    });
  const boardGesture = Gesture.Simultaneous(panGesture, pinchGesture);

  /**
   * Animated style applied to the board container.
   * Uses translateX/Y for GPU-accelerated rendering (no layout recalc).
   */
  const boardAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  // ── Register camera pan callback for TokenLayer to drive during animation ──
  useEffect(() => {
    CameraController.register(centerOnPosition);
    return () => CameraController.unregister();
  }, [centerOnPosition]);

  // ── Center camera on DÉPART when GameScreen mounts ──
  useEffect(() => {
    centerOnPosition(0);
  }, []);

  // ── Camera follow: center on active player during ALL active phases ──
  useEffect(() => {
    if (players.length === 0) return;
    const currentPlayer = players[currentPlayerIndex];
    // Follow the player on every phase change except during movement animation
    // (TokenLayer handles camera during ANIMATING_MOVEMENT via CameraController)
    if (turnPhase !== 'ANIMATING_MOVEMENT') {
      centerOnPosition(currentPlayer.position);
    }
  }, [turnPhase, currentPlayerIndex, players.length]);

  // Generate diamond pattern positions for the table surface
  const diamonds = React.useMemo(() => {
    const result = [];
    // Motif discret : 7×7 suffit et évite ~150 vues sous le plateau
    const rows = 7;
    const cols = 7;
    const sX = TOTAL_SIZE / cols;
    const sY = TOTAL_SIZE / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        result.push({
          key: `${r}-${c}`,
          left: c * sX + (r % 2 === 0 ? sX / 2 : 0),
          top: r * sY,
        });
      }
    }
    return result;
  }, []);

  return (
    <View style={styles.container}>
      {/* Layer 1: Pannable & animated board container (includes table surface) */}
      <GestureDetector gesture={boardGesture}>
        <Animated.View style={[styles.boardWrapper, boardAnimatedStyle]}>
          {/* Decorative table surface — Sandy terrain */}
          <View style={styles.tableSurface}>
            {/* Diamond motifs */}
            {diamonds.map(d => (
              <View
                key={d.key}
                style={[styles.diamond, { left: d.left, top: d.top }]}
              />
            ))}

            {/* Ocean strips — edges */}
            <View style={[styles.oceanStrip, styles.oceanTop]} />
            <View style={[styles.oceanStrip, styles.oceanLeft]} />

            {/* River curves flowing across the sand */}
            <View style={[styles.river, { top: '30%', left: '10%', width: '35%', transform: [{ rotate: '15deg' }] }]} />
            <View style={[styles.river, { top: '32%', left: '25%', width: '25%', transform: [{ rotate: '-10deg' }] }]} />
            <View style={[styles.river, { top: '60%', right: '5%', width: '40%', transform: [{ rotate: '-20deg' }] }]} />
            <View style={[styles.river, { top: '62%', right: '15%', width: '30%', transform: [{ rotate: '5deg' }] }]} />
            <View style={[styles.riverWide, { bottom: '20%', left: '20%', width: '50%', transform: [{ rotate: '12deg' }] }]} />

            {/* Subtle watermarks */}
            <Text style={[styles.tableWatermark, { top: TABLE_PADDING / 3, left: TABLE_PADDING / 4 }]}>MADAPOLY</Text>
            <Text style={[styles.tableWatermark, { bottom: TABLE_PADDING / 3, right: TABLE_PADDING / 4 }]}>MADAPOLY</Text>
          </View>

          {/* The actual board, offset by TABLE_PADDING */}
          <View style={styles.boardInner}>
            <BoardLayer />
            <TokenLayer />
          </View>
        </Animated.View>
      </GestureDetector>

      <TouchableOpacity
        style={styles.overviewButton}
        onPress={toggleOverview}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={isOverview ? 'Suivre le pion' : 'Voir tout le plateau'}
      >
        <Text style={styles.overviewIcon}>{isOverview ? '🔍' : '🗺️'}</Text>
      </TouchableOpacity>

      {/* Layer 2: Fixed HUD overlay (passes through touches to board) */}
      {!isSpectator && <HUDLayer />}

      {/* Layer 3: Spectator banner */}
      {isSpectator && (
        <View style={styles.spectatorBanner}>
          <Text style={styles.spectatorBannerText}>👁  Mode spectateur</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#C2A97A',
    overflow: 'hidden',
  },
  boardWrapper: {
    width: TOTAL_SIZE,
    height: TOTAL_SIZE,
    position: 'absolute',
  },
  tableSurface: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#D4C4A0', // Sandy beige
  },
  diamond: {
    position: 'absolute',
    width: 16,
    height: 16,
    backgroundColor: 'rgba(160, 130, 80, 0.08)',
    transform: [{ rotate: '45deg' }],
    borderRadius: 2,
  },
  oceanStrip: {
    position: 'absolute',
    backgroundColor: 'rgba(40, 120, 180, 0.12)',
  },
  oceanTop: {
    top: 0,
    left: 0,
    right: 0,
    height: TABLE_PADDING * 0.6,
    borderBottomLeftRadius: 200,
    borderBottomRightRadius: 80,
  },
  oceanLeft: {
    top: 0,
    left: 0,
    bottom: 0,
    width: TABLE_PADDING * 0.5,
    borderTopRightRadius: 100,
    borderBottomRightRadius: 200,
  },
  river: {
    position: 'absolute',
    height: 3,
    backgroundColor: 'rgba(60, 140, 200, 0.15)',
    borderRadius: 4,
  },
  riverWide: {
    position: 'absolute',
    height: 6,
    backgroundColor: 'rgba(50, 130, 190, 0.12)',
    borderRadius: 6,
  },
  tableWatermark: {
    position: 'absolute',
    fontSize: 48,
    fontFamily: 'Inter_900Black',
    color: 'rgba(160, 130, 80, 0.06)',
    letterSpacing: 10,
    transform: [{ rotate: '-30deg' }],
  },
  boardInner: {
    position: 'absolute',
    top: TABLE_PADDING,
    left: TABLE_PADDING,
    width: BOARD_SIZE,
    height: BOARD_SIZE,
  },
  overviewButton: {
    position: 'absolute',
    top: TOP_BAR_HEIGHT + 10,
    right: 12,
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(18, 18, 18, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    zIndex: 110,
  },
  overviewIcon: {
    fontSize: 20,
  },
  spectatorBanner: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  spectatorBannerText: {
    color: 'rgba(255,255,255,0.7)',
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
  },
});
