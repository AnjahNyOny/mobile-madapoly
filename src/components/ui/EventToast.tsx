import { Icon } from './Icon';
import React, { useEffect } from 'react';
import { DimensionValue, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  withSequence,
  Easing,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { useGameStore, GameEvent } from '../../store/useGameStore';
import { COLORS, FONTS, LIFT } from '../../styles/theme';

/** Couleur du carré d'icône : gain, dépense ou simple annonce. */
const GOOD = ['purchase', 'go-bonus', 'build', 'monopoly'];
const BAD = ['tax', 'jail', 'bankruptcy', 'error', 'rent'];
const eventColor = (type: string) => (GOOD.includes(type) ? COLORS.green : BAD.includes(type) ? COLORS.red : COLORS.ink);

const TOAST_DURATION = 2500; // Auto-dismiss after 2.5s

/**
 * EventToast — annonce posée sur le plateau.
 * Reads lastEvent from the store and displays it briefly.
 * Automatically hides after TOAST_DURATION ms.
 */
export const EventToast = ({ top }: { top: DimensionValue }) => {
  const lastEvent = useGameStore((s) => s.lastEvent);
  const clearEvent = useGameStore((s) => s.clearEvent);

  const progress = useSharedValue(0); // 0 = hidden, 1 = visible

  useEffect(() => {
    if (lastEvent) {
      // Animate in → hold → animate out
      progress.value = withSequence(
        withTiming(1, { duration: 300, easing: Easing.out(Easing.back(1.5)) }),
        withDelay(TOAST_DURATION, withTiming(0, { duration: 250, easing: Easing.in(Easing.ease) }))
      );

      // Clear event after full animation
      const timeout = setTimeout(() => {
        clearEvent();
      }, 300 + TOAST_DURATION + 250 + 100);

      return () => clearTimeout(timeout);
    } else {
      progress.value = withTiming(0, { duration: 200 });
    }
  }, [lastEvent]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 1], [0, 1], Extrapolation.CLAMP),
    transform: [
      { translateY: interpolate(progress.value, [0, 1], [-30, 0], Extrapolation.CLAMP) },
      { scale: interpolate(progress.value, [0, 1], [0.85, 1], Extrapolation.CLAMP) },
    ],
    pointerEvents: progress.value > 0.5 ? 'auto' as const : 'none' as const,
  }));

  // La carte tirée et l'écran de victoire affichent déjà le message en grand
  if (!lastEvent || lastEvent.type === 'card' || lastEvent.type === 'victory') return null;

  return (
    <Animated.View style={[styles.container, { top }, animatedStyle]}>
      <View style={styles.toast}>
        <View style={[styles.icon, { backgroundColor: eventColor(lastEvent.type) }]}>
          <Icon name={lastEvent.icon} size={26} color={COLORS.onColor} />
        </View>
        <Text style={styles.message} numberOfLines={3}>{lastEvent.message}</Text>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: { position: 'absolute', left: 12, right: 60, alignItems: 'center', zIndex: 150 },
  toast: { flexDirection: 'row', alignItems: 'stretch', maxWidth: 420, minHeight: 50, borderRadius: 3, overflow: 'hidden', backgroundColor: COLORS.paper, ...LIFT },
  icon: { width: 50, alignItems: 'center', justifyContent: 'center' },
  message: { flexShrink: 1, alignSelf: 'center', color: COLORS.ink, fontSize: 19, lineHeight: 22, fontFamily: FONTS.bold, paddingVertical: 8, paddingHorizontal: 14 },
});
