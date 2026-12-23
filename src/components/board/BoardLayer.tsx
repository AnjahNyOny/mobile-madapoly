import React from 'react';
import { StyleSheet, View, Image } from 'react-native';
import { STATIC_BOARD } from '../../constants';
import { BOARD_SIZE, CORNER_TILE_SIZE, getTileLayout } from '../../utils/mathHelpers';
import { COLORS } from '../../styles/theme';
import { SpaceTile } from './SpaceTile';
import { OwnershipPlaques } from './OwnershipPlaques';

/**
 * BoardLayer renders the complete 40-tile Monopoly board as a large square.
 * Each tile is positioned absolutely using getTileLayout().
 * The center of the board displays the game logo.
 */
export const BoardLayer = () => {
  return (
    <View style={styles.board}>
      {/* Center area — custom central board image */}
      <View style={styles.centerArea}>
        <Image
          source={require('../../../assets/images/central-board-mada.webp')}
          style={styles.centerImage}
          resizeMode="contain"
        />
      </View>

      {/* Render all 40 tiles */}
      {STATIC_BOARD.map((space, index) => {
        const layout = getTileLayout(index);
        return <SpaceTile key={space.id} space={space} layout={layout} />;
      })}

      {/* Ownership plaques in the center area */}
      <OwnershipPlaques />
    </View>
  );
};

const styles = StyleSheet.create({
  board: {
    width: BOARD_SIZE,
    height: BOARD_SIZE,
    backgroundColor: COLORS.ink,
    borderWidth: 2,
    borderColor: COLORS.ink,
    shadowColor: '#2A0709',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 12,
  },
  centerArea: {
    position: 'absolute',
    top: CORNER_TILE_SIZE,
    left: CORNER_TILE_SIZE,
    right: CORNER_TILE_SIZE,
    bottom: CORNER_TILE_SIZE,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.paper,
    overflow: 'hidden',
  },
  centerImage: {
    width: '100%',
    height: '100%',
  },
});
