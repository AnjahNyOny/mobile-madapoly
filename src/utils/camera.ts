import { makeMutable } from 'react-native-reanimated';
import { getTileCenter } from './mathHelpers';

const start = getTileCenter(0);

/**
 * Point du plateau que la caméra suit. Le pion actif y écrit sa position à chaque
 * image (TokenLayer) ; GameScreen fait glisser la vue vers ce point.
 */
export const cameraFocus = { x: makeMutable(start.x), y: makeMutable(start.y) };
