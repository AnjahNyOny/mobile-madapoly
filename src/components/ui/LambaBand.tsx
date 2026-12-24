import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { COLORS } from '../../styles/theme';

const STEP = 18;
const HEIGHT = 9;

/** Losanges d'une couleur, tracés en un seul chemin. */
const diamonds = (count: number, start: number, every: number, half: number) => {
  let d = '';
  for (let i = start; i < count; i += every) {
    const cx = i * STEP + STEP / 2;
    d += `M${cx - half * 1.6} ${HEIGHT / 2}L${cx} ${HEIGHT / 2 - half}L${cx + half * 1.6} ${HEIGHT / 2}L${cx} ${HEIGHT / 2 + half}Z`;
  }
  return d;
};

/** Frise tissée inspirée du lamba, signature visuelle du jeu. */
export const LambaBand = React.memo(() => {
  const [width, setWidth] = useState(0);
  const count = Math.ceil(width / STEP);
  return (
    <View style={styles.band} onLayout={e => setWidth(e.nativeEvent.layout.width)} pointerEvents="none">
      {width > 0 && (
        <Svg width={width} height={HEIGHT}>
          <Path d={diamonds(count, 0, 3, 3.4)} fill={COLORS.gold} />
          <Path d={diamonds(count, 1, 3, 3.4)} fill={COLORS.paper} />
          <Path d={diamonds(count, 2, 3, 3.4)} fill="#2FA35B" />
          <Rect x={0} y={0} width={width} height={1} fill={COLORS.gold} />
          <Rect x={0} y={HEIGHT - 1} width={width} height={1} fill={COLORS.gold} />
        </Svg>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  band: { height: HEIGHT, width: '100%', overflow: 'hidden', backgroundColor: '#9E2A1B' },
});
