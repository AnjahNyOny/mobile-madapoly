import React, { useEffect, useState, useCallback } from 'react';
import { Image, StyleSheet, Text, Modal, Pressable } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  runOnJS,
} from 'react-native-reanimated';
import { useGameStore } from '../../store/useGameStore';
import { GameCard } from '../../constants/cards';
import { TILE_ART } from '../../constants/tileArt';
import { COLORS, FONTS, LIFT, RADIUS } from '../../styles/theme';

const FLIP_DURATION = 400;
// Le jeu enchaîne après ~2,5 s (readCard, PRE_MOVE_CARD) : la carte ne doit pas masquer la suite
const AUTO_CLOSE_MS = 2500;

export const CardModal = () => {
  const lastEvent = useGameStore(s => s.lastEvent);
  const [visible, setVisible] = useState(false);
  const [card, setCard] = useState<GameCard | null>(null);

  const overlayOpacity = useSharedValue(0);
  const cardScale = useSharedValue(0.5);
  const cardRotateY = useSharedValue(0);

  const closeCard = useCallback(() => {
    overlayOpacity.value = withTiming(0, { duration: 200 });
    cardScale.value = withTiming(0.8, { duration: 200 }, () => {
      runOnJS(setVisible)(false);
    });
  }, []);

  useEffect(() => {
    if (lastEvent?.type === 'card' && lastEvent.card) {
      setCard(lastEvent.card);
      setVisible(true);
    }
  }, [lastEvent]);

  useEffect(() => {
    if (!visible || !card) return;
    // Reset values
    overlayOpacity.value = 0;
    cardScale.value = 0.5;
    cardRotateY.value = 0;

    // Animate in
    overlayOpacity.value = withTiming(1, { duration: 250 });
    cardScale.value = withSpring(1, { damping: 12, stiffness: 120 });

    // Flip after short delay
    const flipTimer = setTimeout(() => {
      cardRotateY.value = withTiming(180, { duration: FLIP_DURATION });
    }, 250);

    // Auto close
    const closeTimer = setTimeout(() => {
      closeCard();
    }, AUTO_CLOSE_MS + 250);

    return () => {
      clearTimeout(flipTimer);
      clearTimeout(closeTimer);
    };
  }, [visible, card]);

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value,
  }));

  const cardWrapperStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: cardScale.value },
    ],
  }));

  const backStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: 1000 },
      { rotateY: `${cardRotateY.value}deg` },
    ],
    opacity: cardRotateY.value < 90 ? 1 : 0,
  }));

  const frontStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: 1000 },
      { rotateY: `${cardRotateY.value - 180}deg` },
    ],
    opacity: cardRotateY.value >= 90 ? 1 : 0,
  }));

  if (!visible || !card) return null;

  const isChance = card.type === 'chance';
  const art = TILE_ART[isChance ? '7' : '2'];

  return (
    <Modal visible={visible} transparent animationType="none">
      <Animated.View style={[styles.overlay, overlayStyle]}>
        <Pressable style={styles.pressableOverlay} onPress={closeCard}>
          <Animated.View style={[styles.cardWrapper, cardWrapperStyle]}>
            {/* Dos */}
            <Animated.View style={[styles.cardFace, backStyle]}>
              <Image source={art} style={styles.backArt} resizeMode="cover" />
            </Animated.View>
            {/* Face */}
            <Animated.View style={[styles.cardFace, frontStyle]}>
              <Image source={art} style={styles.frontArt} resizeMode="cover" />
              <Text style={styles.title}>{isChance ? 'Ankamantatra' : 'Magie-Magie'}</Text>
              <Text style={styles.text}>{card.text}</Text>
            </Animated.View>
          </Animated.View>
        </Pressable>
      </Animated.View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: COLORS.dim },
  pressableOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  cardWrapper: { width: '100%', maxWidth: 340, height: 300 },
  cardFace: { ...StyleSheet.absoluteFillObject, padding: 10, borderRadius: RADIUS + 3, backgroundColor: COLORS.paper, backfaceVisibility: 'hidden', ...LIFT },
  backArt: { width: '100%', height: '100%' },
  frontArt: { width: '100%', height: 150 },
  title: { color: COLORS.ink, fontSize: 28, fontFamily: FONTS.bold, textAlign: 'center', marginTop: 10 },
  text: { flex: 1, color: COLORS.ink, fontSize: 20, lineHeight: 25, fontFamily: FONTS.regular, textAlign: 'center', paddingHorizontal: 10, marginTop: 6 },
});
