import { create } from 'zustand';
import { Auction, GameState, Player, TurnPhase, TradeOffer, GameLogEntry } from '../types';
import { STATIC_BOARD } from '../constants';
import { calculateRent, hasMonopoly } from '../utils/rentCalculator';
import {
  MIN_RAISE, applyTradeToBoard, autoLiquidate, freeSpaceIds, nextAuctionTurn, canBuild, canMortgage, canSellHouse, computeNetWorth, getSpace,
  houseSellPrice, liquidationValue, mortgageValue, unmortgageCost, validateTrade, bankStock,
} from '../engine/rules';
import { formatCurrency, shuffleArray } from '../utils/mathHelpers';
import { CHANCE_CARDS, COMMUNITY_CHEST_CARDS, GameCard } from '../constants/cards';
import { NetworkManager } from '../network/NetworkManager';
import { saveGameState, clearSession, clearGameState, loadSession, saveSession } from '../utils/sessionStorage';

// ─── Turn timeout system ───
let turnTimeoutTimer: any = null;
let turnUpdateInterval: any = null;
let turnTimeoutStart: number = 0;
export const TURN_TIMEOUT_MS = 15000; // 15 seconds
const DEBT_TIMEOUT_MS = 45000; // Régler une dette demande plus de réflexion

// ─── Host grace timer (client-side, global so GameScreen can cancel it) ───
let hostGraceTimer: ReturnType<typeof setTimeout> | null = null;

// ─── Connected client type (host-side, persisted across screen changes) ───
export interface ConnectedClient {
  socketId: string;
  playerId: string;
  name?: string;
  avatar?: string;
  isReady?: boolean;
}

// ─── Event types for UI notifications ───
export interface GameEvent {
  id?: string; // Attribué par le store : évite de rejouer un événement resynchronisé
  type: 'info' | 'purchase' | 'tax' | 'jail' | 'go-bonus' | 'rent' | 'bankruptcy' | 'victory' | 'build' | 'sell' | 'error' | 'card' | 'monopoly';
  message: string;
  icon: string;
  card?: GameCard;
}

interface GameActions {
  initGame: (playersSetup: Pick<Player, 'id' | 'name' | 'isBot' | 'avatar'>[]) => void;
  rollDice: (isManual?: boolean) => void;
  endAnimation: () => void;
  resolveSpace: () => void;
  buyProperty: () => void;
  skipPurchase: (isManual?: boolean) => void;
  placeBid: (playerId: string, amount: number) => void;
  passAuction: (playerId: string) => void;
  buildHouse: (propertyId: string) => void;
  sellHouse: (propertyId: string) => void;
  mortgageProperty: (propertyId: string) => void;
  unmortgageProperty: (propertyId: string) => void;
  endTurn: () => void;
  handleTimeout: () => void;
  clearEvent: () => void;
  handleBankruptcy: (bankruptPlayerId: string, creditorId: string | null) => void;
  settleDebt: () => void;
  
  // ── Jail Actions ──
  payBail: () => void;
  useJailCard: () => void;
  rollForJailBreak: (isManual?: boolean) => void;
  
  // ── Gameplay ──
  forfeit: () => void;
  
  // ── Trade Actions ──
  proposeTrade: (offer: Omit<TradeOffer, 'id'>) => void;
  respondToTrade: (accept: boolean) => void;
  cancelTrade: () => void;
  
  // ── Network Integration ──
  setNetworkRole: (role: NetworkRole, clientId?: string | null) => void;
  setLocalPlayerId: (id: string) => void;
  setLocalPlayerInfo: (name: string, avatar: string) => void;
  setNetworkStatus: (status: 'connected' | 'disconnected' | 'host_disconnected') => void;
  convertHostToBot: () => void;
  syncState: (newState: Partial<GameStoreState>) => void;
  setAppScreen: (screen: 'lobby' | 'game') => void;
  resetToLobby: () => void;
  returnToRoomLobby: () => void;
  returnClientToRoom: () => void;
  setConnectedClients: (clients: ConnectedClient[] | ((prev: ConnectedClient[]) => ConnectedClient[])) => void;
  startHostGraceTimer: () => void;
  cancelHostGraceTimer: () => void;
  
  // ── UI Modal States ──
  setSelectedPlayerIdForProps: (id: string | null) => void;
  setSelectedSpaceIdForDetail: (id: string | null) => void;
  setIsGameLogOpen: (isOpen: boolean) => void;

  // ── Win Conditions ──
  setWinCondition: (condition: WinCondition) => void;
  setChronoEndTime: (ts: number | null) => void;
  checkChronoExpired: () => void;
  
  // ── Turn Timeout Management ──
  startTurnTimeout: (durationMs?: number) => void;
  restartPhaseTimer: () => void;

  // ── Pause (solo uniquement) ──
  pauseSolo: (reason: string) => void;
  resumeSolo: (reason: string) => void;
  clearTurnTimeout: () => void;
  setTurnTimeRemaining: (remaining: number | null) => void;
}

export type WinCondition =
  | { type: 'last_standing' }
  | { type: 'fortune_limit'; amount: number }
  | { type: 'chrono'; durationMs: number };

export type NetworkRole = 'local' | 'host' | 'client' | 'spectator';

export type NetworkStatus = 'connected' | 'disconnected' | 'host_disconnected';

interface GameStoreState extends GameState {
  lastEvent: GameEvent | null;
  networkRole: NetworkRole;
  networkStatus: NetworkStatus;
  clientId: string | null;
  localPlayerId: string | null;
  localPlayerName: string;
  localPlayerAvatar: string;
  appScreen: 'lobby' | 'game';
  connectedClients: ConnectedClient[];
  winCondition: WinCondition;
  chronoEndTime: number | null;
  turnTimeRemaining: number | null;
  soloPausedAt: number | null; // Début de la pause en cours, sinon null

  // UI Modal states (local only, not not broadcasted)
  selectedPlayerIdForProps: string | null;
  selectedSpaceIdForDetail: string | null;
  isGameLogOpen: boolean;
  // Track intentional quit to prevent auto-rejoin
  intentionalQuit: boolean;
}

/** État partagé envoyé aux autres joueurs. Les pioches restent chez l'hôte. */
export const getNetworkSnapshot = (state: GameStoreState) => {
  const { players, board, currentPlayerIndex, turnPhase, consecutiveDoubles, lastDiceRoll, rollCount, actionDeadline, lastEvent, gameLog, turnCount, activeTradeOffer, winCondition, chronoEndTime, turnTimeRemaining, debtCreditorId, winnerId, auction } = state;
  return { players, board, currentPlayerIndex, turnPhase, consecutiveDoubles, lastDiceRoll, rollCount, actionDeadline, lastEvent, gameLog: gameLog.slice(0, 40), turnCount, activeTradeOffer, winCondition, chronoEndTime, turnTimeRemaining, debtCreditorId, winnerId, auction };
};

// Helper to broadcast state if host
const broadcastIfHost = (getState: () => GameStoreState) => {
  const state = getState();
  if (state.networkRole === 'host') {
    const payload = getNetworkSnapshot(state);
    NetworkManager.broadcast({ type: 'STATE_UPDATE', payload });
    const { chanceDeck, communityChestDeck, connectedClients } = state;
    saveGameState({ ...payload, chanceDeck, communityChestDeck, _connectedClients: connectedClients });
  }
};

/** Raisons de pause actives : la partie reprend quand il n'en reste aucune. */
const pauseReasons = new Set<string>();

let eventSeq = 0;
let lastSyncedEventId: string | undefined;

/** Clients et spectateurs affichent l'état de l'hôte sans exécuter les règles. */
const isReplica = (role: NetworkRole) => role === 'client' || role === 'spectator';

export const useGameStore = create<GameStoreState & GameActions>((setOriginal, get) => {
  // Wrap `set` to automatically append new events to the gameLog
  const set = (partial: any, replace?: boolean) => {
    if (typeof partial === 'object' && partial !== null && 'lastEvent' in partial) {
      if (partial.lastEvent && !partial.lastEvent.id) {
        partial = { ...partial, lastEvent: { ...partial.lastEvent, id: `${Date.now()}-${++eventSeq}` } };
      }
      const event = partial.lastEvent;
      // If an event is provided and is different from the last one
      if (event && event !== get().lastEvent) {
        const entry: GameLogEntry = {
          icon: event.icon,
          message: event.message,
          type: event.type || 'info',
          turn: get().turnCount,
          timestamp: Date.now(),
          playerName: get().players[get().currentPlayerIndex]?.name,
        };
        partial.gameLog = [entry, ...(partial.gameLog ?? get().gameLog)].slice(0, 100); // Keep last 100 logs
      }
    }
    setOriginal(partial, replace as any);
  };

  // Helper to add a log entry without triggering a lastEvent
  const addLog = (icon: string, message: string, type: GameLogEntry['type'], extra?: Partial<GameLogEntry>) => {
    const entry: GameLogEntry = {
      icon,
      message,
      type,
      turn: get().turnCount,
      timestamp: Date.now(),
      playerName: get().players[get().currentPlayerIndex]?.name,
      ...extra,
    };
    setOriginal({ gameLog: [entry, ...get().gameLog].slice(0, 100) });
  };

  /**
   * Le joueur courant est à découvert : il a une chance de se renflouer.
   * Les bots liquident tout de suite ; un joueur insolvable fait faillite.
   */
  const handleShortfall = (creditorId: string | null) => {
    const { players, currentPlayerIndex, board } = get();
    const player = players[currentPlayerIndex];
    if (player.balance + liquidationValue(player.id, board) < 0) {
      get().handleBankruptcy(player.id, creditorId);
      return;
    }
    set({ turnPhase: 'IN_DEBT', debtCreditorId: creditorId });
    if (player.isBot) {
      get().settleDebt();
      return;
    }
    set({ lastEvent: { type: 'error', message: `${player.name} doit trouver ${-player.balance} AR !`, icon: 'lifebuoy' } });
    get().startTurnTimeout(DEBT_TIMEOUT_MS);
    broadcastIfHost(get);
  };

  /** Reprend la partie dès que la dette est couverte. */
  const closeDebtIfPaid = () => {
    const { turnPhase, players, currentPlayerIndex } = get();
    if (turnPhase !== 'IN_DEBT' || players[currentPlayerIndex].balance < 0) return;
    get().clearTurnTimeout();
    set({ turnPhase: 'END_OF_TURN', debtCreditorId: null });
  };

  const endGame = (winner: Player | undefined, message: string, icon = 'trophy') => {
    get().clearTurnTimeout();
    set({
      turnPhase: 'GAME_OVER',
      winnerId: winner?.id ?? null,
      actionDeadline: null,
      activeTradeOffer: null,
      auction: null,
      debtCreditorId: null,
      lastEvent: { type: 'victory', message, icon },
    });
    broadcastIfHost(get);
  };

  /** Joueur dont on attend une action : l'enchérisseur pendant une vente, sinon le joueur du tour. */
  const actingPlayer = () => {
    const { auction, players, currentPlayerIndex } = get();
    return auction ? players.find(p => p.id === auction.turnId) : players[currentPlayerIndex];
  };

  /** Met un terrain libre aux enchères. Le joueur du tour parle en dernier. */
  const startAuction = (spaceId: string) => {
    const { players, currentPlayerIndex } = get();
    const starter = players[currentPlayerIndex];
    addLog('gavel', `${getSpace(spaceId)!.name} est mis aux enchères`, 'info');
    get().clearTurnTimeout();
    set({ turnPhase: 'AUCTION', actionDeadline: null, activeTradeOffer: null });
    continueAuction({
      spaceId, bid: 0, bidderId: null, turnId: starter.id,
      activeIds: players.filter(p => !p.isBankrupt).map(p => p.id),
    });
  };

  /** Donne la parole au joueur suivant, ou conclut la vente. */
  const continueAuction = (auction: Auction) => {
    const next = nextAuctionTurn(auction, get().players);
    if (next) {
      set({ auction: { ...auction, ...next } });
      get().startTurnTimeout();
      broadcastIfHost(get);
      return;
    }

    const { players, board } = get();
    const space = getSpace(auction.spaceId)!;
    const winner = players.find(p => p.id === auction.bidderId);
    get().clearTurnTimeout();
    if (!winner) {
      set({
        auction: null,
        turnPhase: 'END_OF_TURN',
        lastEvent: { type: 'info', message: `Personne n'achète ${space.name}`, icon: 'gavel' },
      });
    } else {
      const newBoard = { ...board, [space.id]: { id: space.id, ownerId: winner.id, houseCount: 0 } };
      const completesGroup = !!space.color && hasMonopoly(winner.id, space.color, newBoard);
      set({
        auction: null,
        turnPhase: 'END_OF_TURN',
        board: newBoard,
        players: players.map(p => (p.id === winner.id ? { ...p, balance: p.balance - auction.bid } : p)),
        lastEvent: completesGroup
          ? { type: 'monopoly', message: `MONOPOLE ! ${winner.name} remporte ${space.name} pour ${auction.bid} AR`, icon: 'star' }
          : { type: 'purchase', message: `${winner.name} remporte ${space.name} pour ${auction.bid} AR`, icon: 'gavel' },
      });
    }
    broadcastIfHost(get);
  };

  /** Retire un joueur de la vente en cours (refus, abandon ou faillite). */
  const leaveAuction = (auction: Auction, playerId: string) => {
    // L'ordre commence à la parole en cours : elle passe au suivant si c'est lui qui part
    const from = auction.activeIds.indexOf(auction.turnId);
    const activeIds = [...auction.activeIds.slice(from), ...auction.activeIds.slice(0, from)].filter(id => id !== playerId);
    // Départ du meilleur enchérisseur : la vente repart de zéro
    const rest = { ...auction, activeIds, ...(auction.bidderId === playerId && { bid: 0, bidderId: null }) };
    if (auction.turnId === playerId || auction.bidderId === playerId) {
      continueAuction({ ...rest, turnId: '' });
      return;
    }
    set({ auction: rest });
    broadcastIfHost(get);
  };

  const richest = () => {
    const { players, board } = get();
    return players
      .filter(p => !p.isBankrupt)
      .sort((a, b) => computeNetWorth(b, board) - computeNetWorth(a, board))[0];
  };

  return {
    // --- ÉTAT INITIAL ---
    players: [], 
    board: {}, 
    currentPlayerIndex: 0, 
    turnPhase: 'WAITING_FOR_DICE',
    consecutiveDoubles: 0, 
    lastDiceRoll: null, 
    actionDeadline: null,
    gameLog: [],
    turnCount: 1,
    chanceDeck: [],
    communityChestDeck: [],
    activeTradeOffer: null,
    debtCreditorId: null,
    rollCount: 0,
    winnerId: null,
    auction: null,
    lastEvent: null,
    networkRole: 'local',
    networkStatus: 'connected',
    clientId: null,
    localPlayerId: null,
    localPlayerName: 'Joueur',
    localPlayerAvatar: 'lemur-madagascar',
    appScreen: 'lobby',
    connectedClients: [],
    winCondition: { type: 'last_standing' },
    chronoEndTime: null,
    turnTimeRemaining: null,
    soloPausedAt: null,
    
    // Initial UI states
    selectedPlayerIdForProps: null,
    selectedSpaceIdForDetail: null,
    isGameLogOpen: false,
    intentionalQuit: false,

  // --- ACTIONS ---
  setAppScreen: (screen) => set({ appScreen: screen }),
  setSelectedPlayerIdForProps: (id) => set({ selectedPlayerIdForProps: id }),
  setSelectedSpaceIdForDetail: (id) => set({ selectedSpaceIdForDetail: id }),
  setIsGameLogOpen: (isOpen) => set({ isGameLogOpen: isOpen }),
  setWinCondition: (condition) => set({ winCondition: condition }),
  setChronoEndTime: (ts) => set({ chronoEndTime: ts }),

  checkChronoExpired: () => {
    const { chronoEndTime, turnPhase, board, networkRole } = get();
    if (isReplica(networkRole)) return;
    if (turnPhase === 'GAME_OVER') return;
    if (get().soloPausedAt || !chronoEndTime || Date.now() < chronoEndTime) return;
    const winner = richest();
    endGame(winner, `Temps écoulé ! ${winner?.name || '?'} gagne avec une fortune de ${formatCurrency(computeNetWorth(winner, board))} !`);
  },

  setNetworkRole: (role, clientId = null) => {
    set({ networkRole: role, clientId });
  },

  setLocalPlayerId: (id) => {
    set({ localPlayerId: id });
  },

  setLocalPlayerInfo: (name, avatar) => {
    set({ localPlayerName: name, localPlayerAvatar: avatar });
  },

  setNetworkStatus: (status) => {
    set({ networkStatus: status });
  },

  setConnectedClients: (clients) => {
    if (typeof clients === 'function') {
      set({ connectedClients: clients(get().connectedClients) });
    } else {
      set({ connectedClients: clients });
    }
  },

  convertHostToBot: () => {
    const { players, localPlayerId, currentPlayerIndex } = get();
    // The "host" player is the non-bot player who is NOT us (the client)
    const isOther = (p: Player) => !p.isBot && p.id !== localPlayerId && !p.isBankrupt;
    const hostPlayer = players.find(p => p.id === 'host' && isOther(p)) ?? players.find(isOther);
    if (!hostPlayer) {
      // No host player found — just resume as connected (already all bots)
      set({ networkStatus: 'connected', networkRole: 'local' });
      return;
    }
    const newPlayers = players.map(p =>
      p.id === hostPlayer.id ? { ...p, isBot: true } : p
    );
    // Check if only bots remain after conversion
    const activeHumans = newPlayers.filter(p => !p.isBot && !p.isBankrupt);
    if (activeHumans.length === 0) {
      // Trigger game over — no human players left
      set({
        players: newPlayers,
        turnPhase: 'GAME_OVER',
        networkStatus: 'connected',
        networkRole: 'local',
        lastEvent: { type: 'victory', message: "Plus aucun joueur humain — partie terminée !", icon: 'crown' },
      });
    } else {
      set({
        players: newPlayers,
        networkStatus: 'connected',
        networkRole: 'local',
      });
      // If it was the host's turn, skip it
      if (players[currentPlayerIndex]?.id === hostPlayer.id) {
        get().endTurn();
      }
      // La vente continue sans l'hôte : relance le délai si c'est à nous de répondre
      if (get().auction) get().restartPhaseTimer();
    }
  },

  syncState: (newState) => {
    if (!newState) return;

    // Preserve local-only fields that must never be overwritten by network sync
    const { networkRole, networkStatus, clientId, localPlayerId, appScreen, lastEvent } = get();
    const next: Partial<GameStoreState> = { ...newState };

    // Un même événement peut arriver dans plusieurs synchronisations : ne pas
    // relancer son toast, son son ou sa carte.
    if (next.lastEvent) {
      if (next.lastEvent.id && next.lastEvent.id === lastSyncedEventId) next.lastEvent = lastEvent;
      else lastSyncedEventId = next.lastEvent.id;
    }

    setOriginal({ ...next, networkRole, networkStatus, clientId, localPlayerId, appScreen });
  },

  resetToLobby: () => {
    const { networkRole, localPlayerId, appScreen } = get();
    const { turnPhase } = get();
    if (networkRole === 'client' && appScreen === 'game' && localPlayerId) {
      // Only forfeit if the game is still active (not GAME_OVER)
      if (turnPhase !== 'GAME_OVER') {
        NetworkManager.sendMessage({ type: 'REQUEST_FORFEIT', payload: { playerId: localPlayerId } });
      }
      // Small delay to let the message flush before the socket is torn down
      setTimeout(() => NetworkManager.cleanup(), 120);
    } else if (networkRole === 'host') {
      // Tell all clients to return to lobby before host disconnects
      NetworkManager.broadcast({ type: 'RETURN_TO_LOBBY' });
      setTimeout(() => NetworkManager.cleanup(), 120);
    } else {
      NetworkManager.cleanup();
    }
    // Clear saved session so auto-rejoin does not trigger
    clearSession();
    clearGameState();
    get().clearTurnTimeout();
    set({
      // Reset game state
      players: [],
      board: {},
      currentPlayerIndex: 0,
      turnPhase: 'WAITING_FOR_DICE',
      consecutiveDoubles: 0,
      lastDiceRoll: null,
      actionDeadline: null,
      lastEvent: null,
      gameLog: [],
      turnCount: 1,
      chanceDeck: [],
      communityChestDeck: [],
      activeTradeOffer: null,
      debtCreditorId: null,
      rollCount: 0,
      winnerId: null,
      auction: null,
      winCondition: { type: 'last_standing' },
      chronoEndTime: null,
      // Reset UI state
      selectedPlayerIdForProps: null,
      selectedSpaceIdForDetail: null,
      isGameLogOpen: false,
      // Reset network state
      networkRole: 'local',
      networkStatus: 'connected',
      clientId: null,
      localPlayerId: null,
      appScreen: 'lobby',
      connectedClients: [],
      intentionalQuit: true,
    });
    // Cancel any pending host grace timer
    if (hostGraceTimer) { clearTimeout(hostGraceTimer); hostGraceTimer = null; }
  },

  returnToRoomLobby: () => {
    const { networkRole, connectedClients } = get();
    if (isReplica(networkRole)) return;

    get().clearTurnTimeout();
    // La partie est finie : un rafraîchissement ne doit plus la restaurer.
    clearGameState();
    const session = loadSession();
    if (session) saveSession({ ...session, gameStarted: false });

    set({
      appScreen: 'lobby',
      connectedClients: connectedClients.map(c => ({ ...c, isReady: false })),
      turnPhase: 'WAITING_FOR_DICE',
      players: [],
      board: {},
      gameLog: [],
      lastEvent: null,
      lastDiceRoll: null,
      activeTradeOffer: null,
      debtCreditorId: null,
      winnerId: null,
      auction: null,
      chronoEndTime: null,
      intentionalQuit: false, // Reset - this is not an intentional quit
    });

    if (networkRole === 'host') {
      NetworkManager.broadcast({ type: 'RETURN_TO_LOBBY', payload: { keepRoom: true } });
    }
  },

  // Côté client : l'hôte relance une partie, on reste dans la room.
  returnClientToRoom: () => {
    set({
      appScreen: 'lobby',
      turnPhase: 'WAITING_FOR_DICE',
      players: [],
      board: {},
      gameLog: [],
      lastEvent: null,
      lastDiceRoll: null,
      activeTradeOffer: null,
      debtCreditorId: null,
      winnerId: null,
      auction: null,
      turnTimeRemaining: null,
      intentionalQuit: false,
    });
  },

  startHostGraceTimer: () => {
    if (hostGraceTimer) clearTimeout(hostGraceTimer);
    hostGraceTimer = setTimeout(() => {
      hostGraceTimer = null;
      useGameStore.getState().setNetworkStatus('host_disconnected');
    }, 60000);
  },

  cancelHostGraceTimer: () => {
    if (hostGraceTimer) {
      clearTimeout(hostGraceTimer);
      hostGraceTimer = null;
    }
  },

  initGame: (playersSetup) => {
    const { networkRole } = get();
    if (networkRole === 'client') return; // Client ne peut pas initier

    const players = playersSetup.map(p => ({
      ...p, 
      balance: 1500, 
      position: 0, 
      inJail: false, 
      jailTurns: 0, 
      hasGetOutOfJailCard: false,
      isBankrupt: false,
      consecutiveTimeouts: 0,
    }));
    const initialChance = shuffleArray(Array.from({ length: 16 }, (_, i) => i));
    const initialCommunity = shuffleArray(Array.from({ length: 16 }, (_, i) => i));

    const { winCondition } = get();
    const chronoEndTime = winCondition.type === 'chrono'
      ? Date.now() + winCondition.durationMs
      : null;

    set({ 
      players, 
      turnPhase: 'WAITING_FOR_DICE', 
      currentPlayerIndex: 0, 
      lastEvent: null, 
      board: {},
      consecutiveDoubles: 0,
      lastDiceRoll: null,
      rollCount: 0,
      activeTradeOffer: null,
      debtCreditorId: null,
      winnerId: null,
      auction: null,
      gameLog: [{ icon: 'flag-checkered', message: 'La partie commence !', type: 'info', turn: 1, timestamp: Date.now() }],
      turnCount: 1,
      chanceDeck: initialChance,
      communityChestDeck: initialCommunity,
      chronoEndTime,
      selectedPlayerIdForProps: null,
      selectedSpaceIdForDetail: null,
      isGameLogOpen: false
    });
    // Start timeout for the first turn
    get().startTurnTimeout();
    broadcastIfHost(get);
  },

  rollDice: (isManual = true) => {
    const { turnPhase, consecutiveDoubles, players, currentPlayerIndex, networkRole } = get();
    if (turnPhase !== 'WAITING_FOR_DICE') return;

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_ROLL_DICE' });
      return;
    }

    const die1 = Math.floor(Math.random() * 6) + 1;
    const die2 = Math.floor(Math.random() * 6) + 1;
    const isDouble = die1 === die2;
    const nextDoublesCount = isDouble ? consecutiveDoubles + 1 : 0;
    
    const newPlayers = [...players];
    const player = { ...newPlayers[currentPlayerIndex] };
    
    // Reset consecutive timeouts only when player rolls dice manually
    if (isManual) {
      player.consecutiveTimeouts = 0;
    }
    newPlayers[currentPlayerIndex] = player;

    // Règle de la prison (3 doubles consécutifs)
    if (nextDoublesCount === 3) {
      player.position = 10; 
      player.inJail = true; 
      newPlayers[currentPlayerIndex] = player;
      get().clearTurnTimeout();
      set({ 
        lastDiceRoll: [die1, die2], 
        rollCount: get().rollCount + 1,
        consecutiveDoubles: 0, 
        players: newPlayers, 
        turnPhase: 'END_OF_TURN',
        lastEvent: { type: 'jail', message: `${player.name} fait 3 doubles ! Direction la prison !`, icon: 'handcuffs' },
      });
      broadcastIfHost(get);
      return;
    }

    const newPosition = (player.position + die1 + die2) % 40;
    
    // Passage par la case Départ → +200 AR
    let event: GameEvent | null = null;
    if (newPosition < player.position) {
      player.balance += 200;
      event = { type: 'go-bonus', message: `${player.name} passe par Départ ! +200 AR`, icon: 'flag-checkered' };
    }
    
    player.position = newPosition;
    newPlayers[currentPlayerIndex] = player;

    set({ 
      lastDiceRoll: [die1, die2], 
      rollCount: get().rollCount + 1,
      consecutiveDoubles: nextDoublesCount, 
      players: newPlayers, 
      turnPhase: 'ANIMATING_MOVEMENT',
      lastEvent: event,
    });
    // Log the dice roll
    const doubleText = isDouble ? ' (DOUBLE !)' : '';
    addLog('dice-multiple', `${player.name} lance ${die1} + ${die2} = ${die1 + die2}${doubleText}`, 'dice', { playerName: player.name });
    // Clear timeout when player acts
    get().clearTurnTimeout();
    broadcastIfHost(get);
  },

  endAnimation: () => {
    const { networkRole, turnPhase } = get();
    // L'animation locale peut finir après que l'hôte a déjà changé de phase.
    if (turnPhase !== 'ANIMATING_MOVEMENT') return;
    if (isReplica(networkRole)) {
      // Client: advance phase locally to unblock UI (host will send correct state soon)
      set({ turnPhase: 'RESOLVING_SPACE' });
      return;
    }
    
    set({ turnPhase: 'RESOLVING_SPACE' });
    broadcastIfHost(get);
    get().resolveSpace();
  },

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // Le Dispatcher (Aiguilleur) — avec détection de faillite
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  resolveSpace: () => {
    const { players, currentPlayerIndex, board, networkRole } = get();
    if (isReplica(networkRole)) return; // Sécurité

    const player = players[currentPlayerIndex];
    const space = STATIC_BOARD[player.position];

    if (!space) {
        set({ turnPhase: 'END_OF_TURN' });
        broadcastIfHost(get);
        return;
    }

    // Log the landing
    addLog('map-marker', `${player.name} arrive sur ${space.name}`, 'move', { playerName: player.name });

    switch (space.type) {
      case 'property':
      case 'railroad':
      case 'utility': {
        const propertyRecord = board[space.id];
        if (!propertyRecord || !propertyRecord.ownerId) {
            const price = space.price || 0;
            if (player.balance >= price) {
                const turn = get().turnCount;
                setTimeout(() => {
                  // Abandon ou fin de partie pendant le délai
                  if (get().turnCount !== turn || get().turnPhase !== 'RESOLVING_SPACE') return;
                  set({ turnPhase: 'WAITING_FOR_DECISION', actionDeadline: Date.now() + 15000 });
                  get().startTurnTimeout();
                  broadcastIfHost(get);
                }, 600);
                return; // broadcastIfHost called inside setTimeout
            } else {
                startAuction(space.id);
            }
        } else if (propertyRecord.ownerId !== player.id) {
            // ── CALCUL AVANCÉ DU LOYER ──
            const owner = players.find(p => p.id === propertyRecord.ownerId);
            const { lastDiceRoll } = get();
            const rentAmount = calculateRent(
              space,
              propertyRecord.ownerId,
              propertyRecord.houseCount,
              board,
              lastDiceRoll
            );
            
            if (owner && rentAmount > 0) {
              const newPlayers = [...players];
              const renterIdx = currentPlayerIndex;
              const ownerIdx = players.findIndex(p => p.id === owner.id);
              
              newPlayers[renterIdx] = { ...newPlayers[renterIdx], balance: newPlayers[renterIdx].balance - rentAmount };
              newPlayers[ownerIdx] = { ...newPlayers[ownerIdx], balance: newPlayers[ownerIdx].balance + rentAmount };

              // Build a descriptive event message
              let rentDetail = `${rentAmount} AR`;
              if (space.type === 'utility') {
                const diceSum = lastDiceRoll ? lastDiceRoll[0] + lastDiceRoll[1] : 0;
                rentDetail = `${rentAmount} AR (${diceSum} × ${rentAmount / diceSum})`;
              }
              
              set({ 
                players: newPlayers, 
                turnPhase: 'END_OF_TURN',
                lastEvent: { 
                  type: 'rent', 
                  message: `${player.name} paie ${rentDetail} de loyer à ${owner.name}`, 
                  icon: space.type === 'utility' ? 'lightning-bolt' : space.type === 'railroad' ? 'train' : 'home' 
                },
              });

              // ── FAILLITE : Vérifier si le payeur est en faillite ──
              if (newPlayers[renterIdx].balance < 0) {
                handleShortfall(owner.id);
              } else {
                broadcastIfHost(get);
              }
            } else {
              set({ turnPhase: 'END_OF_TURN' });
              broadcastIfHost(get);
            }
        } else {
            set({ 
              turnPhase: 'END_OF_TURN',
              lastEvent: { type: 'info', message: `${player.name} est chez soi à ${space.name}`, icon: 'home-heart' },
            });
            broadcastIfHost(get);
        }
        break;
      }
      case 'tax': {
        const taxAmount = space.price || 200;
        const newPlayers = [...players];
        newPlayers[currentPlayerIndex] = { 
          ...newPlayers[currentPlayerIndex], 
          balance: newPlayers[currentPlayerIndex].balance - taxAmount 
        };
        set({ 
          players: newPlayers, 
          turnPhase: 'END_OF_TURN',
          lastEvent: { type: 'tax', message: `${player.name} paie ${taxAmount} AR de taxe !`, icon: 'cash-multiple' },
        });

        // ── FAILLITE : Vérifier si la taxe ruine le joueur ──
        if (newPlayers[currentPlayerIndex].balance < 0) {
          handleShortfall(null); // null = dette envers la banque
        } else {
          broadcastIfHost(get);
        }
        break;
      }
      case 'go-to-jail': {
        const newPlayers = [...players];
        newPlayers[currentPlayerIndex] = {
          ...newPlayers[currentPlayerIndex],
          position: 10,
          inJail: true,
        };
        set({ 
          consecutiveDoubles: 0,
          players: newPlayers, 
          turnPhase: 'END_OF_TURN',
          lastEvent: { type: 'jail', message: `${player.name} va en prison !`, icon: 'handcuffs' },
        });
        broadcastIfHost(get);
        break;
      }
      case 'community-chest':
      case 'chance': {
        const isChance = space.type === 'chance';
        let deck = isChance ? [...get().chanceDeck] : [...get().communityChestDeck];
        
        // Reshuffle if empty
        if (deck.length === 0) {
          deck = shuffleArray(Array.from({ length: 16 }, (_, i) => i));
        }

        const cardIndex = deck.shift()!;
        deck.push(cardIndex); // Put at bottom of deck

        const card = isChance ? CHANCE_CARDS[cardIndex] : COMMUNITY_CHEST_CARDS[cardIndex];
        
        const newPlayers = players.map(pl => ({ ...pl }));
        const p = newPlayers[currentPlayerIndex];

        // Apply card effect
        switch (card.action.type) {
          case 'RECEIVE':
            p.balance += card.action.amount || 0;
            break;
          case 'PAY':
            p.balance -= card.action.amount || 0;
            break;
          case 'PAY_ALL':
            newPlayers.forEach(other => {
              if (other.id !== p.id && !other.isBankrupt) {
                other.balance += card.action.amount || 0;
                p.balance -= card.action.amount || 0;
              }
            });
            break;
          case 'RECEIVE_ALL':
            newPlayers.forEach(other => {
              if (other.id !== p.id && !other.isBankrupt) {
                other.balance -= card.action.amount || 0;
                p.balance += card.action.amount || 0;
              }
            });
            break;
          case 'GO_TO_JAIL':
            p.position = 10;
            p.inJail = true;
            break;
          case 'GET_OUT_OF_JAIL':
            p.hasGetOutOfJailCard = true;
            break;
          case 'MOVE_RELATIVE':
            p.position = (p.position + (card.action.steps || 0) + 40) % 40;
            break;
          case 'MOVE_TO': {
            const targetPos = parseInt(card.action.targetId || '0', 10);
            if (card.action.passGoBonus && targetPos < p.position) {
              p.balance += 200;
            }
            p.position = targetPos;
            break;
          }
          case 'STREET_REPAIRS': {
            let houses = 0, hotels = 0;
            Object.values(board).forEach(s => {
              if (s.ownerId === p.id) {
                if (s.houseCount === 5) hotels++;
                else houses += s.houseCount;
              }
            });
            const cost = houses * (card.action.houseAmount || 0) + hotels * (card.action.hotelAmount || 0);
            p.balance -= cost;
            break;
          }
        }

        // Une carte de déplacement relance l'animation, qui résoudra la case d'arrivée.
        const moved = p.position !== player.position && !p.inJail;
        const stateUpdates: any = {
          players: newPlayers,
          turnPhase: moved ? 'ANIMATING_MOVEMENT' : 'END_OF_TURN',
          ...(p.inJail && { consecutiveDoubles: 0 }),
          lastEvent: { 
            type: 'card', 
            message: `${player.name} a tiré : "${card.text}"`, 
            icon: isChance ? 'cards' : 'treasure-chest',
            card
          },
        };

        if (isChance) stateUpdates.chanceDeck = deck;
        else stateUpdates.communityChestDeck = deck;

        set(stateUpdates);

        // Les autres joueurs peuvent aussi se retrouver à découvert.
        for (const other of newPlayers) {
          if (other.id === p.id || other.isBankrupt || other.balance >= 0) continue;
          const result = autoLiquidate(other, get().board);
          set({
            players: get().players.map(pl => (pl.id === other.id ? { ...pl, balance: result.balance } : pl)),
            board: result.board,
          });
          if (result.balance < 0) get().handleBankruptcy(other.id, p.id);
          if (get().turnPhase === 'GAME_OVER') return;
        }

        if (p.balance < 0) handleShortfall(null);
        else broadcastIfHost(get);
        break;
      }
      case 'free-parking': {
        // « Misy sera aty » : la salle des ventes propose un terrain libre au hasard
        const free = freeSpaceIds(board);
        if (free.length > 0) {
          startAuction(free[Math.floor(Math.random() * free.length)]);
          break;
        }
        set({ turnPhase: 'END_OF_TURN' });
        broadcastIfHost(get);
        break;
      }
      default:
        set({ turnPhase: 'END_OF_TURN' });
        broadcastIfHost(get);
    }
  },

  buyProperty: () => {
    const { players, currentPlayerIndex, board, turnPhase, networkRole } = get();
    if (turnPhase !== 'WAITING_FOR_DECISION') return;

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_BUY_PROPERTY' });
      return;
    }

    const player = players[currentPlayerIndex];
    const space = STATIC_BOARD[player.position];
    if (!space || !space.price || board[space.id]?.ownerId || player.balance < space.price) return;

    const newPlayers = [...players];
    const updatedPlayer = { ...newPlayers[currentPlayerIndex] };
    updatedPlayer.balance -= space.price;
    updatedPlayer.consecutiveTimeouts = 0; // Reset timeouts when player acts manually
    newPlayers[currentPlayerIndex] = updatedPlayer;

    const newBoard = { ...board };
    newBoard[space.id] = {
      id: space.id,
      ownerId: player.id,
      houseCount: 0,
    };

    const completesGroup = !!space.color && hasMonopoly(player.id, space.color, newBoard);
    set({ 
      players: newPlayers, 
      board: newBoard, 
      turnPhase: 'END_OF_TURN', 
      actionDeadline: null,
      lastEvent: completesGroup
        ? { type: 'monopoly', message: `MONOPOLE ! ${player.name} complète le groupe avec ${space.name}`, icon: 'star' }
        : { type: 'purchase', message: `${player.name} achète ${space.name} pour ${space.price} AR !`, icon: 'home' },
    });
    // Clear timeout when player acts
    get().clearTurnTimeout();
    broadcastIfHost(get);
  },

  skipPurchase: (isManual = true) => {
    const { turnPhase, players, currentPlayerIndex, networkRole } = get();
    if (turnPhase !== 'WAITING_FOR_DECISION') return;

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_SKIP_PURCHASE' });
      return;
    }

    const newPlayers = [...players];
    // Only reset consecutive timeouts when player acts manually
    if (isManual) {
      newPlayers[currentPlayerIndex] = {
        ...newPlayers[currentPlayerIndex],
        consecutiveTimeouts: 0
      };
    }

    const player = newPlayers[currentPlayerIndex];
    const space = STATIC_BOARD[player.position];
    set({ players: newPlayers });
    startAuction(space.id);
  },

  placeBid: (playerId, amount) => {
    const { auction, players, networkRole } = get();
    if (!auction || auction.turnId !== playerId) return;
    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_BID', payload: { amount } });
      return;
    }
    const player = players.find(p => p.id === playerId)!;
    if (!Number.isInteger(amount) || amount < auction.bid + MIN_RAISE || amount > player.balance) return;
    if (player.consecutiveTimeouts > 0) {
      set({ players: players.map(p => (p.id === playerId ? { ...p, consecutiveTimeouts: 0 } : p)) });
    }
    addLog('gavel', `${player.name} propose ${amount} AR`, 'info', { playerName: player.name });
    continueAuction({ ...auction, bid: amount, bidderId: playerId });
  },

  passAuction: (playerId) => {
    const { auction, networkRole } = get();
    if (!auction || auction.turnId !== playerId) return;
    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_AUCTION_PASS' });
      return;
    }
    leaveAuction(auction, playerId);
  },

  buildHouse: (propertyId: string) => {
    const { players, board, currentPlayerIndex, networkRole } = get();

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_BUILD_HOUSE', payload: { propertyId } });
      return;
    }

    const player = players[currentPlayerIndex];
    const space = STATIC_BOARD.find(s => s.id === propertyId);
    const record = board[propertyId];

    // Pendant une vente, l'argent engagé doit rester disponible
    if (get().auction || !space?.buildCost || !canBuild(player, propertyId, board)) return;
    const isBuildingHotel = record.houseCount === 4;

    // Execute build
    const newPlayers = [...players];
    newPlayers[currentPlayerIndex] = { ...player, balance: player.balance - space.buildCost };

    const newBoard = { ...board };
    newBoard[propertyId] = { ...record, houseCount: record.houseCount + 1 };

    const buildingName = isBuildingHotel ? 'un hôtel' : 'une maison';
    
    set({
      players: newPlayers,
      board: newBoard,
      lastEvent: { type: 'build', message: `${player.name} construit ${buildingName} sur ${space.name} !`, icon: 'crane' }
    });
    broadcastIfHost(get);
  },

  sellHouse: (propertyId: string) => {
    const { players, board, currentPlayerIndex, networkRole, turnPhase } = get();

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_SELL_HOUSE', payload: { propertyId } });
      return;
    }

    const player = players[currentPlayerIndex];
    const space = STATIC_BOARD.find(s => s.id === propertyId);
    const record = board[propertyId];

    if (!space || !canSellHouse(player.id, propertyId, board)) return;

    // Démolir un hôtel rend 4 maisons : la banque doit les avoir. En cas de dette,
    // on laisse passer pour ne pas bloquer le joueur.
    const isSellingHotel = record.houseCount === 5;
    if (isSellingHotel && turnPhase !== 'IN_DEBT' && bankStock(board).houses < 4) {
      set({ lastEvent: { type: 'error', message: `Pas assez de maisons en banque pour démolir l'hôtel !`, icon: 'alert' } });
      return;
    }

    const sellPrice = houseSellPrice(space);
    const newPlayers = [...players];
    newPlayers[currentPlayerIndex] = { ...player, balance: player.balance + sellPrice };

    const newBoard = { ...board };
    newBoard[propertyId] = { ...record, houseCount: record.houseCount - 1 };

    const buildingName = isSellingHotel ? 'un hôtel' : 'une maison';
    
    set({
      players: newPlayers,
      board: newBoard,
      lastEvent: { type: 'sell', message: `${player.name} vend ${buildingName} sur ${space.name} (+${sellPrice} AR)`, icon: 'hammer' }
    });
    closeDebtIfPaid();
    broadcastIfHost(get);
  },

  mortgageProperty: (propertyId: string) => {
    const { players, board, currentPlayerIndex, networkRole } = get();

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_MORTGAGE', payload: { propertyId } });
      return;
    }

    const player = players[currentPlayerIndex];
    const space = STATIC_BOARD.find(s => s.id === propertyId);
    const record = board[propertyId];

    if (!space || !canMortgage(player.id, propertyId, board)) {
      if (record?.ownerId === player.id && !record.isMortgaged) {
        set({ lastEvent: { type: 'error', message: `Vendez d'abord les maisons du groupe de couleur !`, icon: 'alert' } });
      }
      return;
    }

    const amount = mortgageValue(space);
    const newPlayers = [...players];
    newPlayers[currentPlayerIndex] = { ...player, balance: player.balance + amount };

    const newBoard = { ...board };
    newBoard[propertyId] = { ...record, isMortgaged: true };

    set({
      players: newPlayers,
      board: newBoard,
      lastEvent: { type: 'info', message: `${player.name} hypothèque ${space.name} (+${amount} AR)`, icon: 'bank' }
    });
    closeDebtIfPaid();
    broadcastIfHost(get);
  },

  unmortgageProperty: (propertyId: string) => {
    const { players, board, currentPlayerIndex, networkRole } = get();

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_UNMORTGAGE', payload: { propertyId } });
      return;
    }

    const player = players[currentPlayerIndex];
    const space = STATIC_BOARD.find(s => s.id === propertyId);
    const record = board[propertyId];

    if (get().auction) return;
    if (!space || !space.price || !record || record.ownerId !== player.id || !record.isMortgaged) return;

    const cost = unmortgageCost(space);

    if (player.balance < cost) {
      set({ lastEvent: { type: 'error', message: `Fonds insuffisants pour lever l'hypothèque !`, icon: 'cash-minus' } });
      return;
    }

    const newPlayers = [...players];
    newPlayers[currentPlayerIndex] = { ...player, balance: player.balance - cost };

    const newBoard = { ...board };
    newBoard[propertyId] = { ...record, isMortgaged: false };

    set({
      players: newPlayers,
      board: newBoard,
      lastEvent: { type: 'info', message: `${player.name} lève l'hypothèque de ${space.name} (-${cost} AR)`, icon: 'home-heart' }
    });
    broadcastIfHost(get);
  },

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // endTurn — Saute les joueurs en faillite, détecte la prison
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  endTurn: () => {
    const { players, currentPlayerIndex, turnPhase, networkRole, consecutiveDoubles, winCondition, chronoEndTime, board } = get();
    if (players.length === 0) return;
    if (turnPhase === 'GAME_OVER' || turnPhase === 'AUCTION') return;

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_END_TURN' });
      return;
    }

    const currentPlayer = players[currentPlayerIndex];

    // Rejouer si double (et si le joueur n'est pas en prison suite à 3 doubles ou case "Allez en prison")
    if (consecutiveDoubles > 0 && !currentPlayer.inJail && !currentPlayer.isBankrupt) {
      set({ 
        turnPhase: 'WAITING_FOR_DICE', 
        actionDeadline: null,
        lastEvent: { type: 'info', message: `${currentPlayer.name} a fait un double et rejoue !`, icon: 'dice-multiple' },
      });
      // Restart timer for the new turn (15 seconds again)
      get().startTurnTimeout();
      broadcastIfHost(get);
      return;
    }

    // Trouver le prochain joueur non-en-faillite
    let nextIndex = (currentPlayerIndex + 1) % players.length;
    let attempts = 0;

    while (players[nextIndex].isBankrupt && attempts < players.length) {
      nextIndex = (nextIndex + 1) % players.length;
      attempts++;
    }

    const nextPlayer = players[nextIndex];

    // ── Vérification Fortune Limite ──
    if (winCondition.type === 'fortune_limit') {
      const leader = richest();
      if (leader && computeNetWorth(leader, board) >= winCondition.amount) {
        endGame(leader, `${leader.name} atteint ${formatCurrency(winCondition.amount)} et remporte la partie !`, 'cash-multiple');
        return;
      }
    }

    // ── Vérification Chrono ──
    if (winCondition.type === 'chrono' && chronoEndTime && Date.now() >= chronoEndTime) {
      get().checkChronoExpired();
      return;
    }

    // Si le prochain joueur est en prison → phase IN_JAIL_DECISION
    if (nextPlayer.inJail) {
      set({
        consecutiveDoubles: 0,
        currentPlayerIndex: nextIndex,
        turnPhase: 'IN_JAIL_DECISION',
        actionDeadline: null,
        turnCount: get().turnCount + 1,
        lastEvent: { type: 'jail', message: `${nextPlayer.name} est en prison (Tour ${nextPlayer.jailTurns + 1}/3)`, icon: 'handcuffs' },
      });
    } else {
      set({ 
        consecutiveDoubles: 0,
        currentPlayerIndex: nextIndex, 
        turnPhase: 'WAITING_FOR_DICE', 
        actionDeadline: null,
        turnCount: get().turnCount + 1,
        lastEvent: null,
      });
      addLog('refresh', `C'est au tour de ${nextPlayer.name}`, 'turn', { playerName: nextPlayer.name });
    }
    // Start timeout for next player's turn
    get().startTurnTimeout();
    broadcastIfHost(get);
  },

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // Jail Actions — Les 3 options pour sortir de prison
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * payBail — Payer 50 AR pour sortir immédiatement.
   * Le joueur sort de prison et lance les dés normalement.
   */
  payBail: () => {
    const { turnPhase, players, currentPlayerIndex, networkRole } = get();
    if (turnPhase !== 'IN_JAIL_DECISION') return;

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_PAY_BAIL' });
      return;
    }

    const newPlayers = [...players];
    const player = { ...newPlayers[currentPlayerIndex] };

    if (player.balance < 50) {
      // Pas assez d'argent — reste en prison
      set({
        lastEvent: { type: 'jail', message: `${player.name} n'a pas 50 AR pour la caution !`, icon: 'cash-minus' },
      });
      broadcastIfHost(get);
      return;
    }

    player.balance -= 50;
    player.inJail = false;
    player.jailTurns = 0;
    player.consecutiveTimeouts = 0;
    newPlayers[currentPlayerIndex] = player;

    set({
      players: newPlayers,
      turnPhase: 'WAITING_FOR_DICE',
      lastEvent: { type: 'jail', message: `${player.name} paie 50 AR de caution et sort de prison !`, icon: 'lock-open-variant' },
    });
    get().startTurnTimeout();
    broadcastIfHost(get);
  },

  /**
   * useJailCard — Utiliser la carte "Sortir de prison".
   */
  useJailCard: () => {
    const { turnPhase, players, currentPlayerIndex, networkRole } = get();
    if (turnPhase !== 'IN_JAIL_DECISION') return;

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_USE_JAIL_CARD' });
      return;
    }

    const newPlayers = [...players];
    const player = { ...newPlayers[currentPlayerIndex] };

    if (!player.hasGetOutOfJailCard) return;

    player.hasGetOutOfJailCard = false;
    player.inJail = false;
    player.jailTurns = 0;
    player.consecutiveTimeouts = 0;
    newPlayers[currentPlayerIndex] = player;

    set({
      players: newPlayers,
      turnPhase: 'WAITING_FOR_DICE',
      lastEvent: { type: 'jail', message: `${player.name} utilise sa carte et sort de prison !`, icon: 'cards' },
    });
    get().startTurnTimeout();
    broadcastIfHost(get);
  },

  /**
   * rollForJailBreak — Tenter un double pour s'évader.
   * Double = sortie libre + déplacement.
   * Pas de double = reste en prison, jailTurns++.
   * 3e tentative échouée = sortie forcée avec 50 AR.
   */
  rollForJailBreak: (isManual = true) => {
    const { turnPhase, players, currentPlayerIndex, networkRole } = get();
    if (turnPhase !== 'IN_JAIL_DECISION') return;

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_ROLL_JAIL' });
      return;
    }

    const die1 = Math.floor(Math.random() * 6) + 1;
    const die2 = Math.floor(Math.random() * 6) + 1;
    const isDouble = die1 === die2;

    const newPlayers = [...players];
    const player = { ...newPlayers[currentPlayerIndex] };
    if (isManual) player.consecutiveTimeouts = 0;
    get().clearTurnTimeout();
    const rollCount = get().rollCount + 1;

    if (isDouble) {
      // ── ÉVASION RÉUSSIE ──
      player.inJail = false;
      player.jailTurns = 0;
      const newPosition = (player.position + die1 + die2) % 40;

      // Passage par Départ
      let event: GameEvent = { type: 'jail', message: `${player.name} fait un double ${die1}+${die2} et s'évade !`, icon: 'lock-open-variant' };
      if (newPosition < player.position) {
        player.balance += 200;
        event = { type: 'go-bonus', message: `${player.name} s'évade et passe par Départ ! +200 AR`, icon: 'flag-checkered' };
      }

      player.position = newPosition;
      newPlayers[currentPlayerIndex] = player;

      set({
        lastDiceRoll: [die1, die2],
        rollCount,
        consecutiveDoubles: 0,
        players: newPlayers,
        turnPhase: 'ANIMATING_MOVEMENT',
        lastEvent: event,
      });
      broadcastIfHost(get);
    } else {
      // ── ÉVASION ÉCHOUÉE ──
      player.jailTurns += 1;

      if (player.jailTurns >= 3) {
        // 3e tentative — sortie forcée avec paiement, quitte à hypothéquer
        player.balance -= 50;
        if (player.balance < 0) {
          const result = autoLiquidate(player, get().board);
          player.balance = result.balance;
          set({ board: result.board });
        }
        player.inJail = false;
        player.jailTurns = 0;
        const newPosition = (player.position + die1 + die2) % 40;

        let event: GameEvent = { type: 'jail', message: `${player.name} échoue 3 fois — sortie forcée ! -50 AR`, icon: 'cash-minus' };
        if (newPosition < player.position) {
          player.balance += 200;
        }

        player.position = newPosition;
        newPlayers[currentPlayerIndex] = player;

        set({
          lastDiceRoll: [die1, die2],
        rollCount,
          consecutiveDoubles: 0,
          players: newPlayers,
          turnPhase: 'ANIMATING_MOVEMENT',
          lastEvent: event,
        });

        // Vérifier la faillite après le paiement forcé
        if (player.balance < 0) {
          get().handleBankruptcy(player.id, null);
        } else {
          broadcastIfHost(get);
        }
      } else {
        // Reste en prison — tour consommé
        newPlayers[currentPlayerIndex] = player;
        set({
          lastDiceRoll: [die1, die2],
        rollCount,
          players: newPlayers,
          turnPhase: 'END_OF_TURN',
          lastEvent: { type: 'jail', message: `${player.name} fait ${die1}+${die2}… pas de double. Reste en prison.`, icon: 'lock' },
        });
        broadcastIfHost(get);
      }
    }
  },

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // TRADE ACTIONS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  proposeTrade: (offer) => {
    const { networkRole } = get();
    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_TRADE', payload: offer });
      return;
    }

    const error = get().activeTradeOffer ? 'Un échange est déjà en cours'
      : get().auction ? 'Une enchère est en cours'
      : validateTrade(offer, get().players, get().board);
    if (error) {
      set({ lastEvent: { type: 'error', message: `Échange impossible : ${error}`, icon: 'alert' } });
      broadcastIfHost(get);
      return;
    }

    const tradeId = 'trade-' + Date.now();
    const fullOffer: TradeOffer = { ...offer, id: tradeId };
    
    set({ activeTradeOffer: fullOffer });
    broadcastIfHost(get);
  },

  respondToTrade: (accept) => {
    const { networkRole, activeTradeOffer, players, board } = get();

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'RESPOND_TRADE', payload: { accept } });
      return;
    }

    if (!activeTradeOffer) return;

    if (!accept) {
      set({ 
        activeTradeOffer: null,
        lastEvent: { type: 'info', message: `L'échange a été refusé.`, icon: 'close' }
      });
      broadcastIfHost(get);
      return;
    }

    // Process the trade!
    // La situation a pu changer depuis la proposition.
    const error = validateTrade(activeTradeOffer, players, board);
    if (error) {
      set({ activeTradeOffer: null, lastEvent: { type: 'error', message: `Échange annulé : ${error}`, icon: 'alert' } });
      broadcastIfHost(get);
      return;
    }
    const { fromPlayerId, toPlayerId, offerMoney, requestMoney } = activeTradeOffer;
    
    const newPlayers = [...players];
    const fromIdx = newPlayers.findIndex(p => p.id === fromPlayerId);
    const toIdx = newPlayers.findIndex(p => p.id === toPlayerId);

    // Money transfer
    newPlayers[fromIdx] = { ...newPlayers[fromIdx], balance: newPlayers[fromIdx].balance - offerMoney + requestMoney };
    newPlayers[toIdx] = { ...newPlayers[toIdx], balance: newPlayers[toIdx].balance + offerMoney - requestMoney };

    // Properties transfer
    const newBoard = applyTradeToBoard(activeTradeOffer, board);

    set({
      players: newPlayers,
      board: newBoard,
      activeTradeOffer: null,
      lastEvent: { type: 'info', message: `${newPlayers[fromIdx].name} et ${newPlayers[toIdx].name} ont conclu un échange !`, icon: 'handshake' }
    });
    closeDebtIfPaid();
    broadcastIfHost(get);
  },

  cancelTrade: () => {
    const { networkRole } = get();
    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'CANCEL_TRADE' });
      return;
    }
    set({ activeTradeOffer: null });
    broadcastIfHost(get);
  },

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // forfeit — Abandon volontaire (forfait)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  forfeit: () => {
    const { networkRole, localPlayerId, players } = get();

    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_FORFEIT', payload: { playerId: localPlayerId } });
      return;
    }

    // Host or local: bankrupt the local player
    if (localPlayerId) {
      const found = players.find(p => p.id === localPlayerId);
      if (found && !found.isBankrupt) {
        get().handleBankruptcy(localPlayerId, null);
      }
    }
  },

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // handleBankruptcy — Gestion complète de la faillite
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  handleBankruptcy: (bankruptPlayerId: string, creditor: string | null) => {
    const { players, board, currentPlayerIndex, turnPhase, debtCreditorId, activeTradeOffer } = get();
    if (turnPhase === 'GAME_OVER') return;
    const bankruptPlayer = players.find(p => p.id === bankruptPlayerId);
    if (!bankruptPlayer || bankruptPlayer.isBankrupt) return;

    // Abandonner pendant une dette profite au créancier, pas à la banque.
    const isDebtor = turnPhase === 'IN_DEBT' && players[currentPlayerIndex].id === bankruptPlayerId;
    const creditorId = creditor ?? (isDebtor ? debtCreditorId : null);

    // 1. Marquer la faillite. Le créancier a déjà reçu la somme entière : on lui
    // retire ce que le débiteur n'a pas pu payer.
    const newPlayers = players.map(p => {
      if (p.id === bankruptPlayerId) return { ...p, isBankrupt: true, balance: 0 };
      if (p.id === creditorId) return { ...p, balance: Math.max(0, p.balance + bankruptPlayer.balance) };
      return p;
    });
    const bankruptName = bankruptPlayer.name;
    const involved = activeTradeOffer
      && [activeTradeOffer.fromPlayerId, activeTradeOffer.toPlayerId].includes(bankruptPlayerId);
    set({ debtCreditorId: null, ...(involved && { activeTradeOffer: null }) });

    // 2. Transférer ou libérer les propriétés
    const newBoard = { ...board };
    for (const spaceId in newBoard) {
      if (newBoard[spaceId].ownerId === bankruptPlayerId) {
        if (creditorId) {
          // Faillite par loyer → les propriétés vont au créancier
          newBoard[spaceId] = { ...newBoard[spaceId], ownerId: creditorId };
        } else {
          // Faillite par taxe/banque → les propriétés reviennent à la banque
          newBoard[spaceId] = { ...newBoard[spaceId], ownerId: null, houseCount: 0, isMortgaged: false };
        }
      }
    }

    // 3. Compter les joueurs encore actifs
    const activePlayers = newPlayers.filter(p => !p.isBankrupt);
    const activeHumans = activePlayers.filter(p => !p.isBot);
    
    if (activePlayers.length <= 1 || activeHumans.length === 0) {
      // ── VICTOIRE OU FIN DE PARTIE ──
      // Un seul joueur reste, ou plus aucun joueur humain
      set({ players: newPlayers, board: newBoard });
      const winner = richest();
      endGame(winner, `${winner?.name || '?'} remporte la partie !`, 'crown');
    } else {
      // Le jeu continue — afficher la notification de faillite
      const creditorName = creditorId 
        ? players.find(p => p.id === creditorId)?.name || 'un joueur'
        : 'la banque';

      set({
        players: newPlayers,
        board: newBoard,
        lastEvent: { 
          type: 'bankruptcy', 
          message: `${bankruptName} fait faillite ! Ses propriétés vont à ${creditorName}.`,
          icon: 'skull'
        },
      });
      
      // Si c'est le tour du joueur qui vient de faire faillite/d'abandonner, on passe le tour
      const { auction } = get();
      if (auction?.activeIds.includes(bankruptPlayerId)) {
        leaveAuction(auction, bankruptPlayerId);
      } else if (auction) {
        broadcastIfHost(get);
      } else if (players[currentPlayerIndex].id === bankruptPlayerId) {
        // Laisse le temps de lire l'annonce (useBotLogic enchaîne sur endTurn).
        get().clearTurnTimeout();
        set({ turnPhase: 'END_OF_TURN' });
        broadcastIfHost(get);
      } else {
        broadcastIfHost(get);
      }
    }
  },

  /** Vend et hypothèque automatiquement de quoi couvrir la dette du joueur courant. */
  settleDebt: () => {
    const { turnPhase, players, currentPlayerIndex, board, networkRole } = get();
    if (turnPhase !== 'IN_DEBT') return;
    if (networkRole === 'client') {
      NetworkManager.sendMessage({ type: 'REQUEST_SETTLE_DEBT' });
      return;
    }
    const player = players[currentPlayerIndex];
    const result = autoLiquidate(player, board);
    set({
      players: players.map(p => (p.id === player.id ? { ...p, balance: result.balance } : p)),
      board: result.board,
      lastEvent: { type: 'sell', message: `${player.name} vend ou hypothèque pour payer sa dette`, icon: 'bank' },
    });
    if (result.balance < 0) {
      get().handleBankruptcy(player.id, null);
      return;
    }
    closeDebtIfPaid();
    broadcastIfHost(get);
  },

  clearEvent: () => {
    // clearEvent is UI only, no need to broadcast, just clear local state
    set({ lastEvent: null });
  },

  handleTimeout: () => {
    const { turnPhase, networkRole, currentPlayerIndex, players, auction } = get();
    if (networkRole === 'client') return; // Host handles timeouts
    // Ne pas répondre à une enchère vaut retrait, sans compter comme inactivité
    if (auction) {
      get().passAuction(auction.turnId);
      return;
    }
    // Seules les phases qui attendent une action du joueur comptent comme inactivité
    if (!['WAITING_FOR_DICE', 'WAITING_FOR_DECISION', 'IN_JAIL_DECISION', 'IN_DEBT'].includes(turnPhase)) return;
    
    const currentPlayer = players[currentPlayerIndex];
    if (!currentPlayer || currentPlayer.isBot) return;
    
    // Increment consecutive timeouts counter
    const newPlayers = [...players];
    const playerIndex = currentPlayerIndex; // Use current index directly
    
    if (playerIndex >= 0 && playerIndex < newPlayers.length) {
      newPlayers[playerIndex] = {
        ...newPlayers[playerIndex],
        consecutiveTimeouts: (newPlayers[playerIndex].consecutiveTimeouts || 0) + 1
      };
    }
    
    // Check if player has 3 consecutive timeouts
    if (newPlayers[playerIndex].consecutiveTimeouts >= 3) {
      set({ players: newPlayers });
      addLog('alarm', `${currentPlayer.name} éliminé pour inactivité`, 'bankrupt');
      get().handleBankruptcy(currentPlayer.id, null);
      return;
    }
    
    // Update players with incremented counter BEFORE executing action
    set({ players: newPlayers });
    
    // Broadcast the updated state with new consecutiveTimeouts
    broadcastIfHost(get);
    
    // Execute the timeout action (pass isManual=false so consecutiveTimeouts is NOT reset)
    if (turnPhase === 'WAITING_FOR_DICE') get().rollDice(false); // Auto roll, don't reset timeouts
    else if (turnPhase === 'WAITING_FOR_DECISION') get().skipPurchase(false);
    else if (turnPhase === 'IN_JAIL_DECISION') get().rollForJailBreak(false);
    else if (turnPhase === 'IN_DEBT') get().settleDebt();
  },

  startTurnTimeout: (durationMs = TURN_TIMEOUT_MS) => {
    const { networkRole } = get();
    
    // Clients don't manage timeouts — host handles them
    if (networkRole === 'client') {
      const currentPlayer = actingPlayer();
      if (currentPlayer?.isBot) {
        set({ turnTimeRemaining: null });
      } else {
        set({ turnTimeRemaining: durationMs });
      }
      return;
    }

    // En pause : restartPhaseTimer relancera le compte à la reprise
    if (get().soloPausedAt) return;

    // Host AND local manage the actual timeout
    // Clear existing timers
    if (turnTimeoutTimer) {
      clearTimeout(turnTimeoutTimer);
      turnTimeoutTimer = null;
    }
    if (turnUpdateInterval) {
      clearInterval(turnUpdateInterval);
      turnUpdateInterval = null;
    }
    
    // Don't set timeout for bots
    const currentPlayer = actingPlayer();
    if (currentPlayer?.isBot) {
      set({ turnTimeRemaining: null });
      return;
    }

    // Record start time and set initial remaining time
    turnTimeoutStart = Date.now();
    set({ turnTimeRemaining: durationMs });
    
    // L'affichage est en secondes : inutile de redessiner (ou d'émettre) plus souvent
    turnUpdateInterval = setInterval(() => {
      const elapsed = Date.now() - turnTimeoutStart;
      const remaining = Math.max(0, Math.round((durationMs - elapsed) / 1000) * 1000);
      set({ turnTimeRemaining: remaining });
      
      // Broadcast timer update to clients (host only)
      if (networkRole === 'host') {
        NetworkManager.broadcast({
          type: 'TIMER_UPDATE',
          payload: { turnTimeRemaining: remaining }
        });
      }
      
      if (remaining <= 0) {
        clearInterval(turnUpdateInterval);
        turnUpdateInterval = null;
      }
    }, 1000);
    
        turnTimeoutTimer = setTimeout(() => {
      if (turnUpdateInterval) {
        clearInterval(turnUpdateInterval);
        turnUpdateInterval = null;
      }
      get().handleTimeout();
    }, durationMs);
  },

  /** Relance le compte à rebours adapté à la phase en cours. */
  restartPhaseTimer: () => {
    const { turnPhase, players } = get();
    if (players.length === 0) return;
    if (turnPhase === 'IN_DEBT') get().startTurnTimeout(DEBT_TIMEOUT_MS);
    else if (['WAITING_FOR_DICE', 'WAITING_FOR_DECISION', 'IN_JAIL_DECISION', 'AUCTION'].includes(turnPhase)) {
      get().startTurnTimeout();
    }
  },

  pauseSolo: (reason) => {
    pauseReasons.add(reason);
    if (get().soloPausedAt || get().networkRole !== 'local') return;
    get().clearTurnTimeout();
    set({ soloPausedAt: Date.now() });
  },

  resumeSolo: (reason) => {
    pauseReasons.delete(reason);
    const { soloPausedAt, chronoEndTime } = get();
    if (!soloPausedAt || pauseReasons.size > 0) return;
    set({
      soloPausedAt: null,
      chronoEndTime: chronoEndTime ? chronoEndTime + Date.now() - soloPausedAt : null,
    });
    if (get().appScreen === 'game') get().restartPhaseTimer();
  },

  clearTurnTimeout: () => {
    if (turnTimeoutTimer) {
      clearTimeout(turnTimeoutTimer);
      turnTimeoutTimer = null;
    }
    if (turnUpdateInterval) {
      clearInterval(turnUpdateInterval);
      turnUpdateInterval = null;
    }
    set({ turnTimeRemaining: null });
  },

  setTurnTimeRemaining: (remaining: number | null) => {
    set({ turnTimeRemaining: remaining });
  },
};});
