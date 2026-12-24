import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View, Dimensions } from 'react-native';
import Animated, {
  useSharedValue, useAnimatedStyle, withDelay, withTiming, Easing, interpolate,
} from 'react-native-reanimated';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');
// Drapeau malgache + or
const CONFETTI_COLORS = ['#FFFFFF', '#E10214', '#1FB25A', '#F5C842'];

const Piece = ({ index }: { index: number }) => {
  const p = useMemo(() => ({
    left: Math.random() * 100,
    drift: (Math.random() - 0.5) * 120,
    spin: 360 + Math.random() * 720,
    duration: 2400 + Math.random() * 1600,
    delay: Math.random() * 900,
    size: 7 + Math.random() * 6,
  }), []);
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withDelay(p.delay, withTiming(1, { duration: p.duration, easing: Easing.in(Easing.sin) }));
  }, []);

  const style = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.85, 1], [1, 1, 0]),
    transform: [
      { translateY: interpolate(progress.value, [0, 1], [-30, SCREEN_HEIGHT]) },
      { translateX: progress.value * p.drift },
      { rotate: `${progress.value * p.spin}deg` },
    ],
  }));

  return (
    <Animated.View
      style={[
        styles.piece,
        { left: `${p.left}%`, width: p.size, height: p.size * 1.6, backgroundColor: CONFETTI_COLORS[index % 4] },
        style,
      ]}
    />
  );
};

/** Pluie de confettis jouée une fois, à la victoire. */
export const Confetti = () => (
  <View style={styles.layer} pointerEvents="none">
    {Array.from({ length: 36 }, (_, i) => <Piece key={i} index={i} />)}
  </View>
);

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFillObject, zIndex: 200, overflow: 'hidden' },
  piece: { position: 'absolute', top: 0, borderRadius: 2 },
});
