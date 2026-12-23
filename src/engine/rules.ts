/**
 * rules.ts — Règles pures du jeu (aucun état, aucun effet de bord).
 *
 * Le store, les bots et les boutons de l'interface s'appuient tous sur ces
 * fonctions : un bouton actif correspond donc toujours à une action acceptée.
 */
import { STATIC_BOARD, COLOR_GROUPS, RAILROAD_IDS, UTILITY_IDS, BoardSpace } from '../constants';
import { Auction, BoardDynamicState, Player, TradeOffer } from '../types';
import { hasMonopoly, countOwned } from '../utils/rentCalculator';

export const BANK_HOUSES = 32;
export const BANK_HOTELS = 12;

export const getSpace = (id: string): BoardSpace | undefined => STATIC_BOARD.find(s => s.id === id);

export const mortgageValue = (space: BoardSpace) => Math.floor((space.price || 0) / 2);
export const unmortgageCost = (space: BoardSpace) => Math.ceil((space.price || 0) * 0.55); // 50 % + 10 % d'intérêt
export const houseSellPrice = (space: BoardSpace) => Math.floor((space.buildCost || 0) / 2);

const groupOf = (space: BoardSpace): string[] =>
  space.type === 'property' && space.color ? COLOR_GROUPS[space.color] || [] : [];

const ownedIds = (playerId: string, board: BoardDynamicState) =>
  Object.keys(board).filter(id => board[id].ownerId === playerId);

export const bankStock = (board: BoardDynamicState) => {
  let houses = BANK_HOUSES;
  let hotels = BANK_HOTELS;
  Object.values(board).forEach(r => {
    if (r.houseCount === 5) hotels--;
    else houses -= r.houseCount;
  });
  return { houses, hotels };
};

// ─── Construction / vente / hypothèque ───

export const canBuild = (player: Player, spaceId: string, board: BoardDynamicState): boolean => {
  const space = getSpace(spaceId);
  const record = board[spaceId];
  if (!space?.buildCost || !space.color || !record || record.ownerId !== player.id) return false;
  if (!hasMonopoly(player.id, space.color, board)) return false;
  const group = groupOf(space);
  if (group.some(id => board[id]?.isMortgaged)) return false;
  if (record.houseCount >= 5 || player.balance < space.buildCost) return false;
  if (record.houseCount > Math.min(...group.map(id => board[id].houseCount))) return false;
  const stock = bankStock(board);
  return record.houseCount === 4 ? stock.hotels > 0 : stock.houses > 0;
};

export const canSellHouse = (playerId: string, spaceId: string, board: BoardDynamicState): boolean => {
  const space = getSpace(spaceId);
  const record = board[spaceId];
  if (!space?.buildCost || !record || record.ownerId !== playerId || record.houseCount <= 0) return false;
  return record.houseCount >= Math.max(...groupOf(space).map(id => board[id]?.houseCount || 0));
};

export const canMortgage = (playerId: string, spaceId: string, board: BoardDynamicState): boolean => {
  const space = getSpace(spaceId);
  const record = board[spaceId];
  if (!space?.price || !record || record.ownerId !== playerId || record.isMortgaged) return false;
  return !groupOf(space).some(id => (board[id]?.houseCount || 0) > 0);
};

/** Terrains sur lesquels le joueur peut construire maintenant. */
export const buildableIds = (player: Player, board: BoardDynamicState) =>
  ownedIds(player.id, board).filter(id => canBuild(player, id, board));

// ─── Fortune et liquidation ───

/** Argent + valeur des biens (moitié si hypothéqués) + constructions. */
export const computeNetWorth = (player: Player, board: BoardDynamicState): number => {
  if (player.isBankrupt) return -1;
  return ownedIds(player.id, board).reduce((sum, id) => {
    const space = getSpace(id)!;
    const land = board[id].isMortgaged ? mortgageValue(space) : space.price || 0;
    return sum + land + board[id].houseCount * (space.buildCost || 0);
  }, player.balance);
};

/** Argent que le joueur peut réunir en vendant et en hypothéquant tout. */
export const liquidationValue = (playerId: string, board: BoardDynamicState): number =>
  ownedIds(playerId, board).reduce((sum, id) => {
    const space = getSpace(id)!;
    const land = board[id].isMortgaged ? 0 : mortgageValue(space);
    return sum + land + board[id].houseCount * houseSellPrice(space);
  }, 0);

/**
 * Vend le minimum pour ramener le solde à zéro ou plus, en sacrifiant d'abord
 * les biens isolés, puis les maisons, puis les groupes complets.
 */
export const autoLiquidate = (player: Player, board: BoardDynamicState) => {
  let balance = player.balance;
  let next = { ...board };
  const sold: string[] = [];
  const byPrice = (a: string, b: string) => (getSpace(a)!.price || 0) - (getSpace(b)!.price || 0);

  while (balance < 0) {
    const mine = ownedIds(player.id, next);
    const mortgageable = mine.filter(id => canMortgage(player.id, id, next)).sort(byPrice);
    const isolated = mortgageable.find(id => {
      const { color } = getSpace(id)!;
      return !color || !hasMonopoly(player.id, color, next);
    });
    const withHouse = mine.filter(id => canSellHouse(player.id, id, next)).sort(byPrice)[0];

    if (!isolated && withHouse) {
      const space = getSpace(withHouse)!;
      next = { ...next, [withHouse]: { ...next[withHouse], houseCount: next[withHouse].houseCount - 1 } };
      balance += houseSellPrice(space);
      sold.push(space.name);
      continue;
    }
    const target = isolated ?? mortgageable[0];
    if (!target) break;
    const space = getSpace(target)!;
    next = { ...next, [target]: { ...next[target], isMortgaged: true } };
    balance += mortgageValue(space);
    sold.push(space.name);
  }
  return { balance, board: next, sold };
};

// ─── Échanges ───

/** Renvoie la raison du refus, ou null si l'échange est valide. */
export const validateTrade = (
  offer: Omit<TradeOffer, 'id'>,
  players: Player[],
  board: BoardDynamicState
): string | null => {
  const from = players.find(p => p.id === offer.fromPlayerId);
  const to = players.find(p => p.id === offer.toPlayerId);
  if (!from || !to || from.id === to.id || from.isBankrupt || to.isBankrupt) return 'Joueur indisponible';
  const amounts = [offer.offerMoney, offer.requestMoney];
  if (amounts.some(n => !Number.isInteger(n) || n < 0)) return 'Montant invalide';
  if (!offer.offerMoney && !offer.requestMoney && !offer.offerProperties.length && !offer.requestProperties.length) {
    return "L'échange est vide";
  }
  if (offer.offerMoney > Math.max(0, from.balance)) return `${from.name} n'a pas assez d'argent`;
  if (offer.requestMoney > Math.max(0, to.balance)) return `${to.name} n'a pas assez d'argent`;
  if (offer.offerProperties.some(id => board[id]?.ownerId !== from.id)) return 'Propriété indisponible';
  if (offer.requestProperties.some(id => board[id]?.ownerId !== to.id)) return 'Propriété indisponible';
  const hasHouses = [...offer.offerProperties, ...offer.requestProperties].some(id =>
    groupOf(getSpace(id)!).some(g => (board[g]?.houseCount || 0) > 0)
  );
  return hasHouses ? "Vendez d'abord les maisons du groupe" : null;
};

const RAILROAD_BONUS = [0, 0, 50, 150, 300];

/** Valeur stratégique d'un portefeuille : un groupe complet vaut bien plus que ses terrains. */
const portfolioScore = (playerId: string, board: BoardDynamicState) => {
  const land = ownedIds(playerId, board).reduce(
    (sum, id) => sum + (getSpace(id)!.price || 0) * (board[id].isMortgaged ? 0.5 : 1), 0);
  const groups = Object.values(COLOR_GROUPS).reduce((sum, ids) => {
    const total = ids.reduce((s, id) => s + (getSpace(id)!.price || 0), 0);
    const owned = countOwned(playerId, ids, board);
    if (owned === ids.length) return sum + total;
    return owned === ids.length - 1 ? sum + total * 0.15 : sum;
  }, 0);
  const utilities = countOwned(playerId, UTILITY_IDS, board) === 2 ? 100 : 0;
  return { land, bonus: groups + RAILROAD_BONUS[countOwned(playerId, RAILROAD_IDS, board)] + utilities };
};

export const applyTradeToBoard = (offer: Omit<TradeOffer, 'id'>, board: BoardDynamicState): BoardDynamicState => {
  const next = { ...board };
  offer.offerProperties.forEach(id => { next[id] = { ...next[id], ownerId: offer.toPlayerId }; });
  offer.requestProperties.forEach(id => { next[id] = { ...next[id], ownerId: offer.fromPlayerId }; });
  return next;
};

/** Un bot accepte s'il y gagne, et exige davantage quand il offre un monopole à l'adversaire. */
export const botAcceptsTrade = (offer: Omit<TradeOffer, 'id'>, players: Player[], board: BoardDynamicState): boolean => {
  if (validateTrade(offer, players, board)) return false;
  const bot = players.find(p => p.id === offer.toPlayerId)!;
  const cash = offer.offerMoney - offer.requestMoney;
  if (bot.balance + cash < 50) return false;

  const after = applyTradeToBoard(offer, board);
  const mine = [portfolioScore(bot.id, board), portfolioScore(bot.id, after)];
  const theirs = [portfolioScore(offer.fromPlayerId, board), portfolioScore(offer.fromPlayerId, after)];
  const myGain = mine[1].land + mine[1].bonus - mine[0].land - mine[0].bonus + cash;
  const theirBonus = Math.max(0, theirs[1].bonus - theirs[0].bonus);
  return myGain >= theirBonus * 0.5;
};

// ─── Enchères ───

export const AUCTION_STEPS = [10, 50, 100];
export const MIN_RAISE = AUCTION_STEPS[0];

/** Joueur suivant capable de surenchérir, ou null si la vente est terminée. */
export const nextAuctionTurn = (auction: Auction, players: Player[]): Pick<Auction, 'turnId' | 'activeIds'> | null => {
  const start = auction.activeIds.indexOf(auction.turnId);
  const order = [...auction.activeIds.slice(start + 1), ...auction.activeIds.slice(0, start + 1)];
  const activeIds = order.filter(id => {
    const p = players.find(x => x.id === id);
    return id === auction.bidderId || (!!p && !p.isBankrupt && p.balance >= auction.bid + MIN_RAISE);
  });
  const turnId = activeIds.find(id => id !== auction.bidderId);
  return turnId ? { turnId, activeIds } : null;
};

/** Terrains que personne ne possède. */
export const freeSpaceIds = (board: BoardDynamicState) =>
  STATIC_BOARD.filter(s => s.price && s.type !== 'tax' && !board[s.id]?.ownerId).map(s => s.id);

// ─── Décisions des bots ───

/** Prix maximal qu'un bot accepte de payer aux enchères. */
export const botAuctionLimit = (bot: Player, spaceId: string, players: Player[], board: BoardDynamicState): number => {
  const space = getSpace(spaceId)!;
  const others = groupOf(space).filter(id => id !== spaceId);
  const completesFor = (id: string) => others.length > 0 && others.every(g => board[g]?.ownerId === id);
  const mine = completesFor(bot.id);
  const interest = mine ? 1.7
    : players.some(p => p.id !== bot.id && completesFor(p.id)) ? 1.3 // empêche un monopole adverse
    : others.some(id => board[id]?.ownerId === bot.id) ? 1.1
    : 0.85;
  // Chaque bot évalue un peu différemment, mais toujours pareil pour un même terrain
  const taste = 0.9 + ([...(bot.id + spaceId)].reduce((n, c) => n + c.charCodeAt(0), 0) % 5) * 0.05;
  return Math.min(Math.round((space.price || 0) * interest * taste), bot.balance - (mine ? 20 : 100));
};

/** Prochaine offre du bot, ou null s'il se retire. */
export const botAuctionBid = (bot: Player, auction: Auction, players: Player[], board: BoardDynamicState): number | null => {
  const room = botAuctionLimit(bot, auction.spaceId, players, board) - auction.bid;
  if (room < MIN_RAISE) return null;
  return auction.bid + (room >= 150 ? 50 : MIN_RAISE);
};

const BOT_RESERVE = 200;

export const botBuildChoice = (bot: Player, board: BoardDynamicState): string | null => {
  const options = buildableIds(bot, board)
    .filter(id => bot.balance - getSpace(id)!.buildCost! >= BOT_RESERVE)
    // Meilleur gain de loyer par ariary investi.
    .map(id => {
      const space = getSpace(id)!;
      const n = board[id].houseCount;
      return { id, score: (space.rent![n + 1] - space.rent![n]) / space.buildCost! };
    })
    .sort((a, b) => b.score - a.score);
  return options[0]?.id ?? null;
};

export const botUnmortgageChoice = (bot: Player, board: BoardDynamicState): string | null =>
  ownedIds(bot.id, board).find(id =>
    board[id].isMortgaged && bot.balance - unmortgageCost(getSpace(id)!) >= BOT_RESERVE * 2) ?? null;

export const botWantsToBuy = (bot: Player, space: BoardSpace, board: BoardDynamicState): boolean => {
  const price = space.price || 0;
  const group = groupOf(space);
  const completes = group.length > 0 && group.every(id => id === space.id || board[id]?.ownerId === bot.id);
  return bot.balance >= price + (completes ? 20 : 150);
};

/** Cherche l'échange qui complète un groupe du bot, contre du cash ou un terrain utile à l'autre. */
export const findBotTrade = (
  bot: Player, players: Player[], board: BoardDynamicState
): Omit<TradeOffer, 'id'> | null => {
  for (const ids of Object.values(COLOR_GROUPS)) {
    const missing = ids.filter(id => board[id]?.ownerId !== bot.id);
    if (missing.length !== 1) continue;
    const wanted = missing[0];
    const owner = players.find(p => p.id === board[wanted]?.ownerId);
    if (!owner || owner.isBankrupt) continue;

    // Terrains isolés du bot qui complètent un groupe de l'autre joueur.
    const swaps = ownedIds(bot.id, board).filter(id => {
      const group = groupOf(getSpace(id)!);
      return group.length > 0 && !ids.includes(id)
        && group.every(g => g === id || board[g]?.ownerId === owner.id);
    });
    const price = getSpace(wanted)!.price!;
    const base = { fromPlayerId: bot.id, toPlayerId: owner.id, requestMoney: 0, requestProperties: [wanted] };
    const candidates = [
      ...swaps.map(id => ({ ...base, offerMoney: 0, offerProperties: [id] })),
      ...swaps.map(id => ({ ...base, offerMoney: Math.round(price / 2), offerProperties: [id] })),
      ...[1.5, 2, 2.5].map(k => ({ ...base, offerMoney: Math.round(price * k), offerProperties: [] as string[] })),
    ];
    const deal = candidates.find(o =>
      bot.balance - o.offerMoney >= 100 && botAcceptsTrade(o, players, board));
    if (deal) return deal;
  }
  return null;
};
