/**
 * botPlayer.ts — Décide de la prochaine action automatique de la partie.
 *
 * Fonction sans timer ni React : le hook useBotLogic l'exécute avec un délai,
 * et les tests l'enchaînent directement pour simuler des parties entières.
 */
import type { useGameStore } from '../store/useGameStore';
import { STATIC_BOARD } from '../constants';
import { botAcceptsTrade, botBuildChoice, botUnmortgageChoice, botWantsToBuy, findBotTrade } from './rules';

type Store = ReturnType<typeof useGameStore.getState>;
export type AutoAction = { delay: number; run: () => void } | null;

const DELAY = { think: 700, build: 550, buy: 900, skip: 600, trade: 1200, endTurn: 900, readEvent: 1600, readCard: 2600 };
const HUMAN_TRADE_TIMEOUT = 25000;
const TRADE_COOLDOWN = 12; // en tours de jeu, par bot

/** Mémoire des propositions, pour que les bots n'insistent pas. */
const lastProposal = new Map<string, number>();
export const resetBotMemory = () => lastProposal.clear();

export const nextAutoAction = (s: Store): AutoAction => {
  const player = s.players[s.currentPlayerIndex];
  if (!player || s.turnPhase === 'GAME_OVER') return null;

  // ── Échange en attente : la partie s'arrête le temps de la réponse ──
  const offer = s.activeTradeOffer;
  if (offer) {
    const target = s.players.find(p => p.id === offer.toPlayerId);
    if (target?.isBot) {
      return { delay: DELAY.trade, run: () => s.respondToTrade(botAcceptsTrade(offer, s.players, s.board)) };
    }
    const proposer = s.players.find(p => p.id === offer.fromPlayerId);
    // Un joueur absent ne doit pas bloquer le tour d'un bot.
    if (proposer?.isBot) return { delay: HUMAN_TRADE_TIMEOUT, run: () => s.respondToTrade(false) };
  }

  if (s.turnPhase === 'END_OF_TURN') {
    const type = s.lastEvent?.type;
    const delay = type === 'card' ? DELAY.readCard
      : type && type !== 'info' ? DELAY.readEvent
      : DELAY.endTurn;
    return { delay, run: s.endTurn };
  }

  if (!player.isBot || player.isBankrupt) return null;

  switch (s.turnPhase) {
    case 'IN_JAIL_DECISION':
      return {
        delay: DELAY.think,
        run: () => {
          if (player.hasGetOutOfJailCard) s.useJailCard();
          else if (player.balance >= 200) s.payBail();
          else s.rollForJailBreak();
        },
      };

    case 'WAITING_FOR_DICE': {
      const build = botBuildChoice(player, s.board);
      if (build) return { delay: DELAY.build, run: () => s.buildHouse(build) };
      const unmortgage = botUnmortgageChoice(player, s.board);
      if (unmortgage) return { delay: DELAY.build, run: () => s.unmortgageProperty(unmortgage) };

      const last = lastProposal.get(player.id);
      if (!offer && (last === undefined || s.turnCount < last || s.turnCount - last >= TRADE_COOLDOWN)) {
        const deal = findBotTrade(player, s.players, s.board);
        if (deal) {
          return {
            delay: DELAY.think,
            run: () => {
              lastProposal.set(player.id, s.turnCount);
              s.proposeTrade(deal);
            },
          };
        }
      }
      return { delay: DELAY.think, run: () => s.rollDice() };
    }

    case 'WAITING_FOR_DECISION': {
      const space = STATIC_BOARD[player.position];
      return botWantsToBuy(player, space, s.board)
        ? { delay: DELAY.buy, run: s.buyProperty }
        : { delay: DELAY.skip, run: () => s.skipPurchase() };
    }

    case 'IN_DEBT':
      return { delay: DELAY.think, run: s.settleDebt };

    default:
      return null;
  }
};
