import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Text } from 'react-native';
import Animated, {
  useSharedValue, useAnimatedStyle, withSequence, withTiming, withSpring, Easing,
} from 'react-native-reanimated';
import { COLORS } from '../../styles/theme';
import { useGameStore } from '../../store/useGameStore';
import { speedFactor } from '../../utils/gameSpeed';

/** Durée du roulement. Le pion attend un peu plus longtemps avant de partir (TokenLayer). */
export const DICE_ROLL_MS = 550;

// Position des points sur une grille 3×3 (0 = haut gauche, 8 = bas droite)
const PIPS: Record<number, number[]> = {
  1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
};

const randomDie = () => Math.floor(Math.random() * 6) + 1;

const Die = ({ value, highlight, direction, rollCount }: {
  value: number | null; highlight: boolean; direction: 1 | -1; rollCount: number;
}) => {
  const rotate = useSharedValue(0);
  const lift = useSharedValue(0);
  const scale = useSharedValue(1);
  const lastRoll = useRef(rollCount);

  useEffect(() => {
    if (lastRoll.current === rollCount) return;
    lastRoll.current = rollCount;
    const ms = DICE_ROLL_MS * speedFactor();
    rotate.value = 0;
    rotate.value = withTiming(360 * direction, { duration: ms, easing: Easing.out(Easing.cubic) });
    lift.value = withSequence(
      withTiming(-26, { duration: ms * 0.4, easing: Easing.out(Easing.quad) }),
      withTiming(0, { duration: ms * 0.6, easing: Easing.bounce }),
    );
    scale.value = withSequence(
      withTiming(1.12, { duration: ms * 0.4 }),
      withSpring(1, { damping: 9, stiffness: 220 }),
    );
  }, [rollCount]);

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateY: lift.value },
      { rotate: `${rotate.value}deg` },
      { scale: scale.value },
    ],
  }));

  return (
    <Animated.View style={[styles.die, highlight && styles.dieDouble, style]}>
      {Array.from({ length: 9 }, (_, i) => (
        <View key={i} style={styles.cell}>
          {value !== null && PIPS[value].includes(i) && (
            <View style={[styles.pip, value === 1 && styles.pipOne]} />
          )}
        </View>
      ))}
    </Animated.View>
  );
};

/**
 * DiceDisplay — deux dés qui roulent à chaque lancer, pour tous les joueurs
 * (bots et adversaires en ligne compris), déclenchés par `rollCount`.
 */
export const DiceDisplay = React.memo(() => {
  const diceRoll = useGameStore((s) => s.lastDiceRoll);
  const rollCount = useGameStore((s) => s.rollCount);
  const [rollingFaces, setRollingFaces] = useState<[number, number] | null>(null);
  const lastRoll = useRef(rollCount);

  useEffect(() => {
    if (lastRoll.current === rollCount) return;
    lastRoll.current = rollCount;
    setRollingFaces([randomDie(), randomDie()]);
    const interval = setInterval(() => setRollingFaces([randomDie(), randomDie()]), 80);
    const stop = setTimeout(() => {
      clearInterval(interval);
      setRollingFaces(null);
    }, DICE_ROLL_MS * 0.8 * speedFactor());
    return () => {
      clearInterval(interval);
      clearTimeout(stop);
    };
  }, [rollCount]);

  const faces = rollingFaces ?? diceRoll;
  const isDouble = !rollingFaces && !!diceRoll && diceRoll[0] === diceRoll[1];

  return (
    <View style={styles.container}>
      <Die value={faces?.[0] ?? null} highlight={isDouble} direction={-1} rollCount={rollCount} />
      {diceRoll && (
        <View style={styles.totalContainer}>
          <Text style={[styles.totalValue, isDouble && styles.totalDouble]}>
            {rollingFaces ? '…' : diceRoll[0] + diceRoll[1]}
          </Text>
          {isDouble && <Text style={styles.doubleLabel}>DOUBLE !</Text>}
        </View>
      )}
      <Die value={faces?.[1] ?? null} highlight={isDouble} direction={1} rollCount={rollCount} />
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  die: {
    width: 48,
    height: 48,
    padding: 6,
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: '#FFFDF7',
    borderRadius: 11,
    borderWidth: 1,
    borderBottomWidth: 3,
    borderColor: 'rgba(0,0,0,0.18)',
  },
  dieDouble: {
    backgroundColor: '#FFF3B0',
    borderColor: COLORS.gold,
  },
  cell: {
    width: '33.33%',
    height: '33.33%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pip: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#1a1a1a',
  },
  pipOne: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: COLORS.madaRed,
  },
  totalContainer: {
    alignItems: 'center',
    minWidth: 44,
  },
  totalValue: {
    fontSize: 22,
    color: COLORS.white,
    fontFamily: 'Inter_900Black',
  },
  totalDouble: {
    color: COLORS.gold,
  },
  doubleLabel: {
    fontSize: 9,
    color: COLORS.gold,
    fontFamily: 'Inter_700Bold',
    letterSpacing: 0.5,
  },
});
