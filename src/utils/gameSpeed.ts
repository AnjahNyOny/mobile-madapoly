import { useGameStore } from '../store/useGameStore';

// ─── Vitesse de jeu (préférence locale, en mémoire comme les sons) ───

let _fast = false;

export const isFastMode = () => _fast;
export const setFastMode = (v: boolean) => {
  _fast = v;
};

/** Multiplicateur des durées. En ligne, tous les joueurs gardent le même rythme. */
export const speedFactor = () =>
  _fast && useGameStore.getState().networkRole === 'local' ? 0.45 : 1;
