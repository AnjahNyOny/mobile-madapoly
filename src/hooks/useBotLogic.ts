/**
 * useBotLogic.ts — Fait avancer la partie automatiquement : tours des bots,
 * réponses aux échanges et passage au joueur suivant.
 *
 * Les décisions sont prises par `nextAutoAction` (src/engine/botPlayer.ts) ;
 * ce hook n'ajoute que le délai qui les rend lisibles à l'écran.
 */
import { useEffect } from 'react';
import { useGameStore } from '../store/useGameStore';
import { nextAutoAction } from '../engine/botPlayer';
import { speedFactor } from '../utils/gameSpeed';

/** À appeler une seule fois dans GameScreen. */
export const useBotLogic = () => {
  const currentPlayerIndex = useGameStore((s) => s.currentPlayerIndex);
  const turnPhase = useGameStore((s) => s.turnPhase);
  const players = useGameStore((s) => s.players);
  const board = useGameStore((s) => s.board);
  const activeTradeOffer = useGameStore((s) => s.activeTradeOffer);
  const auction = useGameStore((s) => s.auction);
  const networkRole = useGameStore((s) => s.networkRole);
  const isPaused = useGameStore((s) => s.soloPausedAt !== null);

  useEffect(() => {
    // Seul l'hôte (ou la partie locale) exécute la logique de jeu.
    if (networkRole === 'client' || networkRole === 'spectator') return;
    if (isPaused) return;
    const action = nextAutoAction(useGameStore.getState());
    if (!action) return;
    const timer = setTimeout(action.run, action.delay * speedFactor());
    return () => clearTimeout(timer);
  }, [turnPhase, currentPlayerIndex, players, board, activeTradeOffer, auction, networkRole, isPaused]);
};
