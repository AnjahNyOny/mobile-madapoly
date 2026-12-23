/**
 * useGameHaptics.ts
 *
 * Hook qui ajoute du game feel via des retours haptiques (vibrations)
 * en écoutant les changements d'état du store Zustand.
 */
import { useEffect, useRef } from 'react';
import * as Haptics from 'expo-haptics';
import { useGameStore } from '../store/useGameStore';

export const useGameHaptics = () => {
  const turnPhase = useGameStore((s) => s.turnPhase);
  const lastEvent = useGameStore((s) => s.lastEvent);
  const rollCount = useGameStore((s) => s.rollCount);

  // Refs to prevent double-firing
  const prevTurnPhase = useRef(turnPhase);
  const prevRollCount = useRef(rollCount);
  const prevEventStr = useRef(lastEvent ? JSON.stringify(lastEvent) : null);

  // 1. Impact moyen : Lancer des dés
  useEffect(() => {
    if (rollCount > prevRollCount.current) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    prevRollCount.current = rollCount;
  }, [rollCount]);

  // 2. Impact léger : Fin du mouvement (arrivée sur une case)
  useEffect(() => {
    if (turnPhase === 'RESOLVING_SPACE' && prevTurnPhase.current === 'ANIMATING_MOVEMENT') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    prevTurnPhase.current = turnPhase;
  }, [turnPhase]);

  // 3. Notifications : Événements du jeu
  useEffect(() => {
    const currentEventStr = lastEvent ? JSON.stringify(lastEvent) : null;
    
    if (lastEvent && currentEventStr !== prevEventStr.current) {
      switch (lastEvent.type) {
        case 'purchase':
        case 'monopoly':
        case 'victory':
        case 'go-bonus':
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          break;
        case 'jail':
        case 'bankruptcy':
        case 'tax':
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
          break;
        case 'rent':
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
          break;
        default:
          break;
      }
      prevEventStr.current = currentEventStr;
    }
  }, [lastEvent]);
};
