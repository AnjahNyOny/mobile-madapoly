/**
 * gameMessages.ts — Traitement unique des messages réseau pendant une partie.
 *
 * NetworkManager ne garde qu'un seul gestionnaire de messages : le lobby et
 * l'écran de jeu passent donc tous les deux par ici.
 */
import { useGameStore } from '../store/useGameStore';

type Packet = { type: string; payload?: any };

/** Actions réservées au joueur dont c'est le tour. */
const turnActions: Record<string, (payload: any) => void> = {
  REQUEST_ROLL_DICE: () => useGameStore.getState().rollDice(),
  REQUEST_BUY_PROPERTY: () => useGameStore.getState().buyProperty(),
  REQUEST_SKIP_PURCHASE: () => useGameStore.getState().skipPurchase(),
  REQUEST_END_TURN: () => useGameStore.getState().endTurn(),
  REQUEST_PAY_BAIL: () => useGameStore.getState().payBail(),
  REQUEST_USE_JAIL_CARD: () => useGameStore.getState().useJailCard(),
  REQUEST_ROLL_JAIL: () => useGameStore.getState().rollForJailBreak(),
  REQUEST_SETTLE_DEBT: () => useGameStore.getState().settleDebt(),
  REQUEST_BUILD_HOUSE: (p) => useGameStore.getState().buildHouse(p?.propertyId),
  REQUEST_SELL_HOUSE: (p) => useGameStore.getState().sellHouse(p?.propertyId),
  REQUEST_MORTGAGE: (p) => useGameStore.getState().mortgageProperty(p?.propertyId),
  REQUEST_UNMORTGAGE: (p) => useGameStore.getState().unmortgageProperty(p?.propertyId),
};

/**
 * Hôte : exécute la demande d'un client après avoir vérifié qui l'envoie.
 * Renvoie true si le paquet était une demande (acceptée ou non).
 */
export const handleHostRequest = (packet: Packet, socketId?: string): boolean => {
  const action = turnActions[packet.type];
  const isShared = ['REQUEST_TRADE', 'RESPOND_TRADE', 'CANCEL_TRADE', 'REQUEST_BID', 'REQUEST_AUCTION_PASS'].includes(packet.type);
  if (!action && !isShared && packet.type !== 'REQUEST_FORFEIT') return false;

  const s = useGameStore.getState();
  const sender = s.connectedClients.find(c => c.socketId === socketId)?.playerId;
  if (!sender) return true;

  if (action) {
    if (s.players[s.currentPlayerIndex]?.id === sender) action(packet.payload);
    return true;
  }

  const offer = s.activeTradeOffer;
  switch (packet.type) {
    case 'REQUEST_FORFEIT':
      s.handleBankruptcy(sender, null);
      break;
    case 'REQUEST_TRADE':
      if (packet.payload?.fromPlayerId === sender) s.proposeTrade(packet.payload);
      break;
    // Le store vérifie que c'est bien à ce joueur de répondre
    case 'REQUEST_BID':
      s.placeBid(sender, packet.payload?.amount);
      break;
    case 'REQUEST_AUCTION_PASS':
      s.passAuction(sender);
      break;
    case 'RESPOND_TRADE':
      if (offer?.toPlayerId === sender) s.respondToTrade(!!packet.payload?.accept);
      break;
    case 'CANCEL_TRADE':
      // La cible annule aussi l'offre quand elle prépare une contre-offre.
      if (offer && [offer.fromPlayerId, offer.toPlayerId].includes(sender)) s.cancelTrade();
      break;
  }
  return true;
};

// Après une reconnexion, l'animation en cours ne peut pas être rejouée.
let justReconnected = false;

/** Gestionnaire complet utilisé tant que l'écran de jeu est affiché. */
export const handleGamePacket = (packet: Packet, socketId?: string) => {
  const s = useGameStore.getState();

  // L'hôte fait autorité : il n'accepte que des demandes, jamais un état.
  if (s.networkRole === 'host') {
    handleHostRequest(packet, socketId);
    return;
  }

  switch (packet.type) {
    case 'HOST_REJOINED':
      justReconnected = true;
      s.cancelHostGraceTimer();
      s.setNetworkStatus('connected');
      break;
    case 'GAME_START':
    case 'STATE_UPDATE': {
      s.cancelHostGraceTimer();
      s.setNetworkStatus('connected');
      const payload = { ...packet.payload };
      if (justReconnected && payload.turnPhase === 'ANIMATING_MOVEMENT' && s.networkRole === 'client') {
        payload.turnPhase = 'RESOLVING_SPACE';
      }
      justReconnected = false;
      s.syncState(payload);
      break;
    }
    case 'TIMER_UPDATE':
      s.setTurnTimeRemaining(packet.payload?.turnTimeRemaining ?? null);
      break;
    case 'RETURN_TO_LOBBY':
      if (packet.payload?.keepRoom && s.networkRole === 'client') s.returnClientToRoom();
      else s.resetToLobby();
      break;
  }
};
