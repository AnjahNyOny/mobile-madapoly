import React from 'react';
import { StyleProp, TextStyle } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { COLORS } from '../../styles/theme';

export type IconName = keyof typeof MaterialCommunityIcons.glyphMap;

/**
 * Icône du jeu. Une seule famille partout, pour un trait homogène.
 * `style` accepte fontSize et color, comme un texte.
 */
export const Icon = ({ name, size = 20, color = COLORS.white, style }: {
  name: string; size?: number; color?: string; style?: StyleProp<TextStyle>;
}) => (
  <MaterialCommunityIcons
    // Le nom peut venir du réseau ou d'une ancienne sauvegarde
    name={name in MaterialCommunityIcons.glyphMap ? (name as IconName) : 'information'}
    size={size}
    color={color}
    style={style}
  />
);
