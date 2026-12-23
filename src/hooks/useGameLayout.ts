import { Platform, StatusBar, useWindowDimensions } from 'react-native';

const TOP_INSET = Platform.OS === 'ios' ? 48 : Platform.OS === 'android' ? StatusBar.currentHeight ?? 24 : 10;
const BOTTOM_INSET = Platform.OS === 'ios' ? 26 : 10;

/** À partir de cette largeur, le web affiche les pièces sur les côtés et tout le plateau. */
const WIDE_MIN_WIDTH = 900;

/** Répartition de l'écran entre le HUD et la zone où l'on voit le plateau. */
export const useGameLayout = () => {
  const window = useWindowDimensions();
  const isWide = Platform.OS === 'web' && window.width >= WIDE_MIN_WIDTH;
  const width = Platform.OS === 'web' && !isWide ? Math.min(window.width, 480) : window.width;
  // Le HUD occupe ces marges ; le plateau se cadre dans le reste
  const hud = isWide
    ? { left: 250, right: 300, top: 0, bottom: 0 }
    : { left: 0, right: 0, top: TOP_INSET + 84, bottom: BOTTOM_INSET + 140 };
  return {
    isWide,
    width,
    height: window.height,
    topInset: TOP_INSET,
    bottomInset: BOTTOM_INSET,
    hud,
    view: {
      width: width - hud.left - hud.right,
      height: window.height - hud.top - hud.bottom,
      centerX: hud.left + (width - hud.left - hud.right) / 2,
      centerY: hud.top + (window.height - hud.top - hud.bottom) / 2,
    },
  };
};
