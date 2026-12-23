import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useGameStore } from '../store/useGameStore';

/** Met la partie solo en pause tant que `active` est vrai (sans effet en ligne). */
export const useSoloPause = (active: boolean, reason: string) => {
  useEffect(() => {
    if (!active) return;
    useGameStore.getState().pauseSolo(reason);
    return () => useGameStore.getState().resumeSolo(reason);
  }, [active, reason]);
};

/** Pause quand l'application passe en arrière-plan (appel, autre application). */
export const usePauseInBackground = () => {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setHidden(state !== 'active'));
    return () => sub.remove();
  }, []);
  useSoloPause(hidden, 'background');
};
