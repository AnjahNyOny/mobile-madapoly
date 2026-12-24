import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore as S } from '../src/store/useGameStore';
import { CHANCE_CARDS, COMMUNITY_CHEST_CARDS } from '../src/constants/cards';
import { STATIC_BOARD } from '../src/constants';
import { nextAutoAction, resetBotMemory } from '../src/engine/botPlayer';
import { botAcceptsTrade, computeNetWorth } from '../src/engine/rules';
import { handleHostRequest, handleGamePacket } from '../src/network/gameMessages';
import type { Player } from '../src/types';

const g = () => S.getState();
const own = (ids: string[], ownerId: string, houseCount = 0) =>
  Object.fromEntries(ids.map(id => [id, { id, ownerId, houseCount }]));
const patch = (i: number, p: Partial<Player>) =>
  S.setState({ players: g().players.map((x, k) => (k === i ? { ...x, ...p } : x)) });
const setup = (kinds = 'hbh') =>
  g().initGame([...kinds].map((k, i) => ({ id: 'abcdefgh'[i], name: 'ABCDEFGH'[i], isBot: k === 'b', avatar: '' })));

beforeEach(() => {
  vi.useFakeTimers();
  resetBotMemory();
  S.setState({ networkRole: 'local', connectedClients: [], winCondition: { type: 'last_standing' } });
  setup();
});

describe('construction', () => {
  it('définit un coût de construction pour chaque propriété', () => {
    expect(STATIC_BOARD.filter(s => s.type === 'property' && !s.buildCost)).toEqual([]);
  });
  it('construit avec un monopole, uniformément', () => {
    S.setState({ board: own(['1', '3'], 'a') });
    g().buildHouse('1');
    g().buildHouse('1'); // refusé : il faut d'abord bâtir sur '3'
    expect(g().board['1'].houseCount).toBe(1);
    expect(g().players[0].balance).toBe(1450);
  });
  it('refuse sans monopole ou si le groupe est hypothéqué', () => {
    S.setState({ board: own(['1'], 'a') });
    g().buildHouse('1');
    expect(g().board['1'].houseCount).toBe(0);
    S.setState({ board: { ...own(['1', '3'], 'a'), '3': { id: '3', ownerId: 'a', houseCount: 0, isMortgaged: true } } });
    g().buildHouse('1');
    expect(g().board['1'].houseCount).toBe(0);
  });
});

describe('cartes', () => {
  const draw = (id: string, position: number) => {
    const chance = CHANCE_CARDS.findIndex(c => c.id === id);
    const chest = COMMUNITY_CHEST_CARDS.findIndex(c => c.id === id);
    if (chance >= 0) S.setState({ chanceDeck: [chance] });
    else S.setState({ communityChestDeck: [chest] });
    patch(0, { position });
    S.setState({ turnPhase: 'RESOLVING_SPACE' });
    g().resolveSpace();
  };
  it('une carte de déplacement résout la case d’arrivée', () => {
    S.setState({ board: own(['9'], 'b') });
    draw('ch_10', 7);
    expect(g().turnPhase).toBe('ANIMATING_MOVEMENT');
    g().endAnimation();
    expect(g().players.map(p => p.balance)).toEqual([1492, 1508, 1500]);
  });
  it('un autre joueur ruiné par une carte est éliminé, pas laissé en négatif', () => {
    patch(1, { balance: 10 });
    draw('cc_7', 2);
    expect(g().players[1].isBankrupt).toBe(true);
    expect(g().players[0].balance).toBe(1500 + 50 + 10);
  });
});

describe('dettes et faillite', () => {
  const land = () => {
    patch(0, { position: 24, balance: 5 });
    S.setState({ turnPhase: 'RESOLVING_SPACE' });
    g().resolveSpace();
  };
  it('laisse un joueur solvable se renflouer puis reprend la partie', () => {
    S.setState({ board: { ...own(['39'], 'a'), ...own(['24'], 'b') } });
    land();
    expect(g().turnPhase).toBe('IN_DEBT');
    g().mortgageProperty('39');
    expect(g().turnPhase).toBe('END_OF_TURN');
    expect(g().players[0].balance).toBe(185);
  });
  it('liquide automatiquement si le joueur ne réagit pas', () => {
    S.setState({ board: { ...own(['39'], 'a'), ...own(['24'], 'b') } });
    land();
    vi.advanceTimersByTime(46000);
    expect(g().board['39'].isMortgaged).toBe(true);
    expect(g().players[0].isBankrupt).toBe(false);
  });
  it('un joueur insolvable donne tout ce qu’il a, sans créer d’argent', () => {
    S.setState({ board: own(['24'], 'b') });
    land();
    expect(g().players[0].isBankrupt).toBe(true);
    expect(g().players[1].balance).toBe(1505);
  });
  it('3 inactivités éliminent vraiment', () => {
    patch(0, { consecutiveTimeouts: 2 });
    g().handleTimeout();
    expect(g().players[0].isBankrupt).toBe(true);
  });
});

describe('tours et victoire', () => {
  it('ne transmet pas les doubles au joueur suivant', () => {
    patch(0, { position: 30 });
    S.setState({ consecutiveDoubles: 2, turnPhase: 'RESOLVING_SPACE' });
    g().resolveSpace();
    g().endTurn();
    expect(g().consecutiveDoubles).toBe(0);
    expect(g().currentPlayerIndex).toBe(1);
  });
  it('le chrono compte les propriétés dans la fortune', () => {
    S.setState({ board: own(['37', '39'], 'b'), chronoEndTime: 1 });
    patch(1, { balance: 1400 });
    g().checkChronoExpired();
    expect(g().winnerId).toBe('b');
  });
});

describe('échanges', () => {
  const offer = (o = {}) => ({
    fromPlayerId: 'a', toPlayerId: 'b', offerMoney: 0, offerProperties: [], requestMoney: 0, requestProperties: [], ...o,
  });
  it('refuse les montants négatifs ou les biens d’autrui', () => {
    S.setState({ board: own(['39'], 'c') });
    g().proposeTrade(offer({ offerMoney: -500 }));
    g().proposeTrade(offer({ offerProperties: ['39'] }));
    expect(g().activeTradeOffer).toBeNull();
  });
  it('un bot refuse de brader et accepte une bonne offre', () => {
    const board = { ...own(['37'], 'a'), ...own(['39'], 'b') };
    expect(botAcceptsTrade(offer({ offerMoney: 400, requestProperties: ['39'] }), g().players, board)).toBe(false);
    expect(botAcceptsTrade(offer({ offerMoney: 900, requestProperties: ['39'] }), g().players, board)).toBe(true);
  });
});

describe('enchères', () => {
  const land = (position = 39) => {
    patch(0, { position });
    S.setState({ turnPhase: 'WAITING_FOR_DECISION' });
    g().skipPurchase();
  };
  it('un terrain refusé part au plus offrant, qui paie son offre', () => {
    land();
    expect(g().auction).toMatchObject({ spaceId: '39', bid: 0, turnId: 'b' });
    g().placeBid('b', 50);
    g().placeBid('c', 100);
    g().passAuction('a');
    g().placeBid('b', 110);
    g().passAuction('c');
    expect(g().auction).toBeNull();
    expect(g().board['39'].ownerId).toBe('b');
    expect(g().players.map(p => p.balance)).toEqual([1500, 1390, 1500]);
    expect(g().turnPhase).toBe('END_OF_TURN');
  });
  it('refuse une offre hors tour, trop basse ou au-dessus du solde', () => {
    land();
    g().placeBid('c', 50);
    g().placeBid('b', 5);
    g().placeBid('b', 1501);
    g().placeBid('b', 20.5);
    expect(g().auction).toMatchObject({ bid: 0, turnId: 'b' });
  });
  it('écarte les joueurs trop pauvres et le terrain reste libre si personne n’enchérit', () => {
    patch(1, { balance: 5 });
    land();
    expect(g().auction!.turnId).toBe('c');
    g().passAuction('c');
    g().passAuction('a');
    expect(g().board['39']).toBeUndefined();
    expect(g().turnPhase).toBe('END_OF_TURN');
  });
  it('le silence vaut retrait sans compter comme inactivité', () => {
    land();
    g().passAuction('b');
    vi.advanceTimersByTime(15000);
    expect(g().auction!.turnId).toBe('a');
    expect(g().players[2].consecutiveTimeouts).toBe(0);
  });
  it('le départ du meilleur enchérisseur relance la vente à zéro', () => {
    g().initGame('abcd'.split('').map(id => ({ id, name: id, isBot: false, avatar: '' })));
    land();
    g().placeBid('b', 300);
    g().handleBankruptcy('b', null);
    expect(g().auction).toMatchObject({ bid: 0, bidderId: null, turnId: 'c' });
    expect(g().auction!.activeIds).not.toContain('b');
  });
  it('« Misy sera aty » met un terrain libre en vente', () => {
    patch(0, { position: 20 });
    S.setState({ turnPhase: 'RESOLVING_SPACE', board: own(['1', '3'], 'b') });
    g().resolveSpace();
    expect(g().turnPhase).toBe('AUCTION');
    expect(['1', '3']).not.toContain(g().auction!.spaceId);
  });
  it('bloque les dépenses et les échanges pendant la vente', () => {
    S.setState({ board: own(['1', '3'], 'a') });
    land();
    g().buildHouse('1');
    g().proposeTrade({ fromPlayerId: 'a', toPlayerId: 'c', offerMoney: 100, offerProperties: [], requestMoney: 0, requestProperties: [] });
    expect(g().board['1'].houseCount).toBe(0);
    expect(g().activeTradeOffer).toBeNull();
  });
  it('en ligne, chacun ne peut enchérir que pour lui-même', () => {
    S.setState({ networkRole: 'host', connectedClients: [{ socketId: 's-c', playerId: 'c' }] });
    land();
    handleHostRequest({ type: 'REQUEST_BID', payload: { amount: 60 } }, 's-c');
    expect(g().auction!.bid).toBe(0);
    g().passAuction('b');
    handleHostRequest({ type: 'REQUEST_BID', payload: { amount: 60 } }, 's-c');
    expect(g().auction).toMatchObject({ bid: 60, bidderId: 'c' });
  });
});

describe('réseau', () => {
  beforeEach(() => S.setState({ networkRole: 'host', connectedClients: [{ socketId: 's-c', playerId: 'c' }] }));
  it('ignore un client qui joue pendant le tour d’un autre', () => {
    handleHostRequest({ type: 'REQUEST_ROLL_DICE' }, 's-c');
    expect(g().rollCount).toBe(0);
    S.setState({ currentPlayerIndex: 2 });
    handleHostRequest({ type: 'REQUEST_ROLL_DICE' }, 's-c');
    expect(g().rollCount).toBe(1);
  });
  it('un client ne peut éliminer que lui-même ni imposer un état à l’hôte', () => {
    handleHostRequest({ type: 'REQUEST_FORFEIT', payload: { playerId: 'a' } }, 's-c');
    expect(g().players.map(p => p.isBankrupt)).toEqual([false, false, true]);
    handleGamePacket({ type: 'STATE_UPDATE', payload: { players: [] } }, 's-c');
    expect(g().players).toHaveLength(3);
  });
  it('un client ne rejoue pas un événement déjà affiché', () => {
    S.setState({ networkRole: 'client' });
    const lastEvent = { id: 'x1', type: 'rent' as const, message: '', icon: '' };
    g().syncState({ lastEvent });
    g().clearEvent();
    g().syncState({ lastEvent: { ...lastEvent } });
    expect(g().lastEvent).toBeNull();
  });
});

describe('parties complètes', () => {
  // Un humain passif (jamais éliminé par le test) laisse les bots jouer jusqu'au bout.
  const play = (bots: number, maxTurns: number) => {
    setup('h' + 'b'.repeat(bots));
    let built = 0;
    let trades = 0;
    let auctions = 0;
    let steps = 0;
    while (g().turnPhase !== 'GAME_OVER' && g().turnCount < maxTurns && steps++ < 60000) {
      const s = g();
      const houses = Object.values(s.board).reduce((n, r) => n + r.houseCount, 0);
      if (s.turnPhase === 'ANIMATING_MOVEMENT') s.endAnimation();
      else if (s.turnPhase === 'RESOLVING_SPACE') vi.advanceTimersByTime(600);
      else {
        // Le joueur humain est piloté par la même logique que les bots.
        const asBots = { ...s, players: s.players.map(p => ({ ...p, isBot: true })) };
        const action = nextAutoAction(asBots);
        if (!action) throw new Error(`Partie bloquée en phase ${s.turnPhase}`);
        action.run();
      }
      const after = g();
      if (Object.values(after.board).reduce((n, r) => n + r.houseCount, 0) > houses) built++;
      if (after.auction && !s.auction) auctions++;
      if (after.lastEvent?.icon === 'handshake' && after.lastEvent !== s.lastEvent) trades++;
      after.players.forEach((p, i) => {
        if (p.balance < 0 && !(after.turnPhase === 'IN_DEBT' && i === after.currentPlayerIndex)) {
          throw new Error(`Solde négatif hors dette : ${p.name} ${p.balance}`);
        }
      });
    }
    const s = g();
    return { over: s.turnPhase === 'GAME_OVER', turns: s.turnCount, built, trades, auctions, worth: s.players.map(p => computeNetWorth(p, s.board)) };
  };
  it('150 parties se jouent sans blocage ni solde incohérent', () => {
    const results = Array.from({ length: 150 }, (_, i) => play(1 + (i % 7), 1500));
    const finished = results.filter(r => r.over);
    const turns = finished.map(r => r.turns).sort((a, b) => a - b);
    console.log(`terminées ${finished.length}/150, médiane ${turns[turns.length >> 1]} tours, ` +
      `avec construction ${results.filter(r => r.built).length}, échanges/partie ${results.reduce((n, r) => n + r.trades, 0) / 150}, enchères/partie ${results.reduce((n, r) => n + r.auctions, 0) / 150}`);
    expect(finished.length).toBeGreaterThan(90);
    expect(results.filter(r => r.built).length).toBeGreaterThan(90);
  }, 60000);
});
