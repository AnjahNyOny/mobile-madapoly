import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Text } from 'react-native';
import Svg, { Ellipse, Path } from 'react-native-svg';
import Animated, {
  useSharedValue, useAnimatedStyle, withSequence, withTiming, Easing,
} from 'react-native-reanimated';
import { COLORS, FONTS } from '../../styles/theme';
import { useGameStore } from '../../store/useGameStore';
import { speedFactor } from '../../utils/gameSpeed';

/** Durée du roulement. Le pion attend un peu plus longtemps avant de partir (TokenLayer). */
export const DICE_ROLL_MS = 800;

type Vec = [number, number, number];
type Mat = [Vec, Vec, Vec]; // lignes

const mul = (a: Mat, b: Mat): Mat =>
  a.map(row => [0, 1, 2].map(j => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j])) as Mat;
const apply = (m: Mat, v: Vec): Vec =>
  m.map(row => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]) as Vec;
const rotX = (a: number): Mat => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
const rotY = (a: number): Mat => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
const rotZ = (a: number): Mat => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];

// Chaque face est la face avant (+z) tournée. Deux faces opposées totalisent 7.
const Q = Math.PI / 2;
const FACES: Record<number, Mat> = {
  1: rotY(0), 6: rotY(2 * Q), 2: rotX(Q), 5: rotX(-Q), 3: rotY(Q), 4: rotY(-Q),
};
const transpose = (m: Mat): Mat => [0, 1, 2].map(i => [m[0][i], m[1][i], m[2][i]]) as Mat;

const G = 0.5; // écart des points, en demi-côtés
const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-G, G], [G, -G]],
  3: [[-G, G], [0, 0], [G, -G]],
  4: [[-G, -G], [G, -G], [-G, G], [G, G]],
  5: [[-G, -G], [G, -G], [0, 0], [-G, G], [G, G]],
  6: [[-G, -G], [-G, 0], [-G, G], [G, -G], [G, 0], [G, G]],
};
const CIRCLE = Array.from({ length: 12 }, (_, i) => [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)]);
const LIGHT: Vec = [-0.35, -0.5, 0.79];

const IVORY: Vec = [255, 249, 232];
const RAFFIA: Vec = [255, 214, 110];

/** Dessine un dé cubique vu en perspective cavalière, à partir de sa rotation. */
const Cube = ({ rotation, size, tint }: { rotation: Mat; size: number; tint: Vec }) => {
  const half = size * 0.31;
  const round = half * 0.42; // arrondi des arêtes, donné par l'épaisseur du trait
  const c = size / 2;
  const project = (face: Mat, x: number, y: number, z = 1) => {
    const p = apply(face, [x * half, y * half, z * half]);
    return `${(c + p[0]).toFixed(1)} ${(c + p[1]).toFixed(1)}`;
  };

  const visible = Object.entries(FACES)
    .map(([value, base]) => {
      const face = mul(rotation, base);
      return { value: Number(value), face, normal: [face[0][2], face[1][2], face[2][2]] as Vec };
    })
    .filter(f => f.normal[2] > 0.02)
    .sort((a, b) => a.normal[2] - b.normal[2]);

  return (
    <Svg width={size} height={size}>
      {visible.map(({ value, face, normal }) => {
        const light = 0.62 + 0.5 * Math.max(0, normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2]);
        const fill = `rgb(${tint.map(v => Math.min(255, Math.round(v * light))).join(',')})`;
        const square = `M${project(face, -1, -1)}L${project(face, 1, -1)}L${project(face, 1, 1)}L${project(face, -1, 1)}Z`;
        const r = value === 1 ? 0.34 : 0.21;
        const pips = PIPS[value]
          .map(([px, py]) => `M${CIRCLE.map(([cx, cy]) => project(face, px + cx * r, py + cy * r, 1.2)).join('L')}Z`)
          .join('');
        return (
          <React.Fragment key={value}>
            <Path d={square} fill={fill} stroke={fill} strokeWidth={round} strokeLinejoin="round" />
            <Path d={pips} fill={value === 1 ? COLORS.madaRed : COLORS.ink} />
          </React.Fragment>
        );
      })}
    </Svg>
  );
};

/** Au repos, le dé est légèrement incliné : la face du résultat domine. */
const restRotation = (value: number, side: 1 | -1) =>
  mul(mul(rotX(-0.2), rotY(0.22 * side)), transpose(FACES[value]));

const Die = ({ value, side, size, rollCount, highlight }: {
  value: number; side: 1 | -1; size: number; rollCount: number; highlight: boolean;
}) => {
  const [spin, setSpin] = useState(0); // 1 = lancé, 0 = posé
  const fly = useSharedValue(0);
  const lift = useSharedValue(0);
  const lastRoll = useRef(rollCount);

  useEffect(() => {
    if (lastRoll.current === rollCount) return;
    lastRoll.current = rollCount;
    const ms = DICE_ROLL_MS * speedFactor();
    fly.value = 1;
    fly.value = withTiming(0, { duration: ms * 0.85, easing: Easing.out(Easing.quad) });
    lift.value = withSequence(
      withTiming(1, { duration: ms * 0.3, easing: Easing.out(Easing.quad) }),
      withTiming(0, { duration: ms * 0.7, easing: Easing.bounce }),
    );
    const start = Date.now();
    let frame = 0;
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / ms);
      setSpin((1 - t) ** 2);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [rollCount]);

  const dieStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: fly.value * side * size * 0.6 },
      { translateY: fly.value * size * 0.9 - lift.value * size * 0.8 },
      { scale: 1 + lift.value * 0.3 },
    ],
  }));
  const shadowStyle = useAnimatedStyle(() => ({
    opacity: 0.4 - lift.value * 0.25,
    transform: [
      { translateX: fly.value * side * size * 0.6 },
      { translateY: fly.value * size * 0.9 },
      { scale: 1 - lift.value * 0.35 },
    ],
  }));

  const roll = spin * Math.PI * 2;
  const rotation = mul(mul(rotX(-roll * 2), rotZ(roll * side)), restRotation(value, side));

  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={[styles.layer, shadowStyle]}>
        <Svg width={size} height={size}>
          <Ellipse cx={size / 2} cy={size * 0.88} rx={size * 0.38} ry={size * 0.11} fill="#1D0D0A" />
        </Svg>
      </Animated.View>
      <Animated.View style={dieStyle}>
        <Cube rotation={rotation} size={size} tint={highlight && spin === 0 ? RAFFIA : IVORY} />
      </Animated.View>
    </View>
  );
};

/**
 * DiceDisplay — deux dés en 3D lancés à chaque tour, pour tous les joueurs
 * (bots et adversaires en ligne compris), déclenchés par `rollCount`.
 */
export const DiceDisplay = React.memo(({ size, totalAbove = false }: { size: number; totalAbove?: boolean }) => {
  const diceRoll = useGameStore((s) => s.lastDiceRoll);
  const rollCount = useGameStore((s) => s.rollCount);
  const [rolling, setRolling] = useState(false);
  const lastRoll = useRef(rollCount);

  useEffect(() => {
    if (lastRoll.current === rollCount) return;
    lastRoll.current = rollCount;
    setRolling(true);
    const stop = setTimeout(() => setRolling(false), DICE_ROLL_MS * speedFactor());
    return () => clearTimeout(stop);
  }, [rollCount]);

  const [a, b] = diceRoll ?? [6, 1];
  const isDouble = !!diceRoll && a === b;

  return (
    <View style={styles.container} accessibilityLabel={diceRoll ? `Dés : ${a} et ${b}` : 'Dés'}>
      <Die value={a} side={-1} size={size} rollCount={rollCount} highlight={isDouble} />
      <Die value={b} side={1} size={size} rollCount={rollCount} highlight={isDouble} />
      {diceRoll && !rolling && (
        <View style={totalAbove ? styles.totalAbove : styles.totalBeside}>
        <View style={[styles.total, isDouble && styles.totalDouble]}>
          <Text style={[styles.totalText, isDouble && styles.totalTextDouble]}>
            {isDouble ? `Double ! ${a + b}` : a + b}
          </Text>
        </View>
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  layer: { position: 'absolute', top: 0, left: 0 },
  // Posé hors du flux : son apparition ne décale pas les dés
  totalBeside: { position: 'absolute', left: '100%', width: 100, alignItems: 'flex-start', paddingLeft: 6 },
  totalAbove: { position: 'absolute', left: 0, right: 0, bottom: '100%', alignItems: 'center' },
  total: {
    minWidth: 40,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignItems: 'center',
    borderRadius: 14,
    backgroundColor: COLORS.background,
  },
  totalDouble: { backgroundColor: COLORS.gold },
  totalText: { color: COLORS.white, fontSize: 20, fontFamily: FONTS.display },
  totalTextDouble: { color: COLORS.ink, fontSize: 15 },
});
