import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('../src/utils/kv', () => ({
  readJson: async (k: string) => (disk.has(k) ? JSON.parse(disk.get(k)!) : null),
  writeJson: async (k: string, v: unknown) => { disk.set(k, JSON.stringify(v)); },
  removeKey: async (k: string) => { disk.delete(k); },
}));

import { useGameStore as S } from '../src/store/useGameStore';
import { loadSoloSave, resumeSoloGame, startAutoSave } from '../src/utils/soloSave';

const g = () => S.getState();
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  stop?.();
  g().resumeSolo('test');
  g().resetToLobby();
  disk.clear();
  stop = startAutoSave();
  S.setState({ networkRole: 'local', localPlayerId: 'player1', winCondition: { type: 'last_standing' } });
  g().initGame([
    { id: 'player1', name: 'Moi', avatar: 'cow', isBot: false },
    { id: 'b1', name: 'Bot', avatar: 'frog', isBot: true },
  ]);
  g().setAppScreen('game');
});

describe('sauvegarde solo', () => {
  it('quitter puis reprendre restaure la partie', async () => {
    S.setState({ board: { '39': { id: '39', ownerId: 'player1', houseCount: 0 } }, turnCount: 12 });
    const decks = [g().chanceDeck, g().communityChestDeck];
    g().resetToLobby();
    expect(g().players).toEqual([]);
    resumeSoloGame((await loadSoloSave())!);
    expect(g().appScreen).toBe('game');
    expect(g().turnCount).toBe(12);
    expect(g().board['39'].ownerId).toBe('player1');
    expect([g().chanceDeck, g().communityChestDeck]).toEqual(decks);
  });

  it('une fermeture pendant le déplacement résout la case une seule fois', async () => {
    S.setState({
      turnPhase: 'ANIMATING_MOVEMENT',
      players: g().players.map((p, i) => (i ? p : { ...p, position: 38 })),
    });
    vi.advanceTimersByTime(300);
    const save = (await loadSoloSave())!;
    g().resetToLobby();
    resumeSoloGame(save);
    expect(g().players[0].balance).toBe(1400);
    expect(g().turnPhase).toBe('END_OF_TURN');
  });

  it('une partie terminée ne peut pas être reprise', async () => {
    vi.advanceTimersByTime(300);
    expect(await loadSoloSave()).not.toBeNull();
    g().forfeit();
    vi.advanceTimersByTime(1000);
    g().resetToLobby();
    expect(await loadSoloSave()).toBeNull();
  });

  it('une partie en ligne n’écrase pas la sauvegarde solo', async () => {
    g().resetToLobby();
    const before = [...disk];
    S.setState({ networkRole: 'host', localPlayerId: 'host' });
    g().initGame([{ id: 'host', name: 'H', avatar: '', isBot: false }, { id: 'c', name: 'C', avatar: '', isBot: false }]);
    g().setAppScreen('game');
    vi.advanceTimersByTime(1000);
    expect([...disk]).toEqual(before);
  });

  it('la pause arrête l’inactivité et le chrono', () => {
    const end = Date.now() + 60000;
    S.setState({ chronoEndTime: end });
    g().pauseSolo('test');
    vi.advanceTimersByTime(120000);
    g().checkChronoExpired();
    expect(g().turnPhase).toBe('WAITING_FOR_DICE');
    expect(g().players[0].consecutiveTimeouts).toBe(0);
    g().resumeSolo('test');
    expect(g().chronoEndTime).toBe(end + 120000);
    vi.advanceTimersByTime(15000);
    expect(g().players[0].consecutiveTimeouts).toBe(1);
  });
});
