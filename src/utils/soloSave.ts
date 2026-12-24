/**
 * soloSave.ts — Sauvegarde automatique de la partie solo et du profil.
 */
import { getNetworkSnapshot, useGameStore } from '../store/useGameStore';
import { readJson, removeKey, writeJson } from './kv';

type Store = ReturnType<typeof useGameStore.getState>;

const SAVE_KEY = 'madapoly_solo_save';
const PROFILE_KEY = 'madapoly_profile';
const VERSION = 1; // à augmenter si le format de l'état change

/** Joueur humain des parties solo (créé par le lobby). */
export const SOLO_PLAYER_ID = 'player1';

const buildSave = (s: Store) => ({
  version: VERSION,
  savedAt: Date.now(),
  // Le chrono est stocké en durée restante : il ne s'écoule pas application fermée
  chronoRemaining: s.chronoEndTime ? Math.max(0, s.chronoEndTime - (s.soloPausedAt ?? Date.now())) : null,
  state: {
    ...getNetworkSnapshot(s),
    chanceDeck: s.chanceDeck,
    communityChestDeck: s.communityChestDeck,
    lastEvent: null,
    turnTimeRemaining: null,
  },
});
export type SoloSave = ReturnType<typeof buildSave>;

const isSoloGame = (s: Store) =>
  s.networkRole === 'local' && s.appScreen === 'game' && s.localPlayerId === SOLO_PLAYER_ID && s.players.length > 0;

export const loadSoloSave = async (): Promise<SoloSave | null> => {
  const save = await readJson<SoloSave>(SAVE_KEY);
  if (save?.version !== VERSION || !save.state?.players?.some(p => p.id === SOLO_PLAYER_ID)) return null;
  return save;
};

export const resumeSoloGame = (save: SoloSave) => {
  const me = save.state.players.find(p => p.id === SOLO_PLAYER_ID)!;
  const s = useGameStore.getState();
  s.setNetworkRole('local');
  useGameStore.setState({
    ...save.state,
    chronoEndTime: save.chronoRemaining === null ? null : Date.now() + save.chronoRemaining,
    localPlayerId: SOLO_PLAYER_ID,
    localPlayerName: me.name,
    localPlayerAvatar: me.avatar,
    selectedPlayerIdForProps: null,
    selectedSpaceIdForDetail: null,
    isGameLogOpen: false,
    appScreen: 'game',
  });
  // Le pion est déjà sur sa case d'arrivée : on la résout sans rejouer l'animation
  if (['ANIMATING_MOVEMENT', 'RESOLVING_SPACE'].includes(save.state.turnPhase)) {
    useGameStore.setState({ turnPhase: 'RESOLVING_SPACE' });
    useGameStore.getState().resolveSpace();
  } else {
    useGameStore.getState().restartPhaseTimer();
  }
};

/** À appeler une fois au démarrage de l'application. */
export const startAutoSave = () => {
  readJson<{ name: string; avatar: string }>(PROFILE_KEY).then(profile => {
    if (profile?.name && profile.avatar) useGameStore.getState().setLocalPlayerInfo(profile.name, profile.avatar);
  });

  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  return useGameStore.subscribe((s, prev) => {
    if (s.localPlayerName !== prev.localPlayerName || s.localPlayerAvatar !== prev.localPlayerAvatar) {
      writeJson(PROFILE_KEY, { name: s.localPlayerName, avatar: s.localPlayerAvatar });
    }

    if (isSoloGame(prev) && !isSoloGame(s)) {
      // Le joueur quitte : enregistre le tout dernier état
      cancel();
      if (prev.turnPhase !== 'GAME_OVER') writeJson(SAVE_KEY, buildSave(prev));
      return;
    }
    if (!isSoloGame(s)) return;
    if (s.turnPhase === 'GAME_OVER') {
      cancel();
      if (prev.turnPhase !== 'GAME_OVER') removeKey(SAVE_KEY);
      return;
    }
    const changed = s.players !== prev.players || s.board !== prev.board || s.turnPhase !== prev.turnPhase
      || s.currentPlayerIndex !== prev.currentPlayerIndex || s.activeTradeOffer !== prev.activeTradeOffer
      || s.auction !== prev.auction
      || s.soloPausedAt !== prev.soloPausedAt;
    if (!changed || timer) return;
    timer = setTimeout(() => {
      timer = null;
      const now = useGameStore.getState();
      if (isSoloGame(now) && now.turnPhase !== 'GAME_OVER') writeJson(SAVE_KEY, buildSave(now));
    }, 300);
  });
};
