import { Icon } from '../components/ui/Icon';
import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, TextInput, SafeAreaView, ActivityIndicator, Clipboard, ScrollView, Platform, Animated, Easing, Image, LayoutAnimation } from 'react-native';
import { COLORS, SPACING, BORDER_RADIUS } from '../styles/theme';
import { NetworkManager } from '../network/NetworkManager';
import { handleHostRequest } from '../network/gameMessages';
import { useGameStore, getNetworkSnapshot } from '../store/useGameStore';
import { RELAY_URL, RELAY_HTTP_URL } from '../constants/config';
import { saveSession, loadSession, clearSession, loadGameState, clearGameState, saveHostSecret, getHostSecret, removeHostSecret } from '../utils/sessionStorage';
import { readJson, writeJson } from '../utils/kv';
import { loadSoloSave, resumeSoloGame, SOLO_PLAYER_ID, SoloSave } from '../utils/soloSave';
import { LambaBand } from '../components/ui/LambaBand';
import { HowToPlay } from '../components/ui/HowToPlay';
import { computeNetWorth } from '../engine/rules';
import { formatCurrency } from '../utils/mathHelpers';
import { getRandomBotNames } from '../utils/botNames';
import { TOKENS, TOKEN_IMAGES, pickBotTokens } from '../constants/tokens';
import LogoLemur from '../../assets/images/logo-lemur.svg';

type LobbyMode = 'select' | 'host' | 'client' | 'online_host' | 'online_client';



const TUTORIAL_KEY = 'madapoly_tutorial_seen';

/** Après une partie en réseau, le lobby se rouvre sur la room encore active. */
const initialMode = (): LobbyMode => {
  const { networkRole, localPlayerId } = useGameStore.getState();
  if (!localPlayerId) return 'select';
  const online = !!NetworkManager.getRoomCode();
  if (networkRole === 'host') return online ? 'online_host' : 'host';
  if (networkRole === 'client') return online ? 'online_client' : 'client';
  return 'select';
};

const describeSave = ({ state }: SoloSave) => {
  const me = state.players.find(p => p.id === SOLO_PLAYER_ID)!;
  const rivals = state.players.filter(p => p.id !== me.id && !p.isBankrupt).length;
  return `Tour ${state.turnCount}  •  Fortune ${formatCurrency(computeNetWorth(me, state.board))}  •  ${rivals} adversaire${rivals > 1 ? 's' : ''}`;
};

export const LobbyScreen = () => {
  const [mode, setMode] = useState<LobbyMode>(initialMode);
  const [soloSave, setSoloSave] = useState<SoloSave | null>(null);
  // 'first' : affiché avant la toute première partie, qui démarre ensuite
  const [help, setHelp] = useState<'none' | 'menu' | 'first'>('none');

  useEffect(() => {
    loadSoloSave().then(setSoloSave);
  }, []);
  const [expandedMode, setExpandedMode] = useState<'solo' | 'lan' | 'online' | null>('solo');

  const toggleMode = (mode: 'solo' | 'lan' | 'online') => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedMode(expandedMode === mode ? null : mode);
  };
  const [hostIp, setHostIp] = useState<string>('');
  const [clientInputIp, setClientInputIp] = useState<string>('');
  // connectedClients lives in Zustand so it persists when LobbyScreen unmounts during game
  const connectedClients = useGameStore(s => s.connectedClients);
  const setConnectedClients = useGameStore(s => s.setConnectedClients);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isLocalReady, setIsLocalReady] = useState(false);
  const [connectionError, setConnectionError] = useState('');
  const [botCount, setBotCount] = useState(3); // Default: 3 bots for solo, adjusts for network
  // Online mode state
  const [roomCode, setRoomCode] = useState<string>(() => NetworkManager.getRoomCode() ?? '');
  const [clientInputRoomCode, setClientInputRoomCode] = useState<string>(() => NetworkManager.getRoomCode() ?? '');
  const [roomCodeCopied, setRoomCodeCopied] = useState(false);
  const [liveRooms, setLiveRooms] = useState<{ roomCode: string; roomName: string | null; status: string; playerCount: number; spectatorCount: number }[]>([]);
  const [isFetchingRooms, setIsFetchingRooms] = useState(false);
  const [onlineRoomName, setOnlineRoomName] = useState<string>('');
  const [pendingRequests, setPendingRequests] = useState<{ socketId: string; playerName: string; playerAvatar: string }[]>([]);
  const [savedSession, setSavedSession] = useState<import('../utils/sessionStorage').SavedSession | null>(null);
  // Map playerId → timer for grace-period bankruptcy
  const bankruptcyTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const setNetworkRole = useGameStore(s => s.setNetworkRole);
  const setLocalPlayerId = useGameStore(s => s.setLocalPlayerId);
  const setLocalPlayerInfo = useGameStore(s => s.setLocalPlayerInfo);
  const localPlayerName = useGameStore(s => s.localPlayerName);
  const localPlayerAvatar = useGameStore(s => s.localPlayerAvatar);
  const setAppScreen = useGameStore(s => s.setAppScreen);
  const syncState = useGameStore(s => s.syncState);
  const initGame = useGameStore(s => s.initGame);
  const appScreen = useGameStore(s => s.appScreen);
  const setWinCondition = useGameStore(s => s.setWinCondition);
  const winCondition = useGameStore(s => s.winCondition);
  const startHostGraceTimer = useGameStore(s => s.startHostGraceTimer);
  const cancelHostGraceTimer = useGameStore(s => s.cancelHostGraceTimer);

  const fetchLiveRooms = async () => {
    setIsFetchingRooms(true);
    try {
      const res = await fetch(`${RELAY_HTTP_URL}/rooms`);
      const data = await res.json();
      setLiveRooms(data);
    } catch {
      setLiveRooms([]);
    } finally {
      setIsFetchingRooms(false);
    }
  };

  const handleRejoin = async (session: import('../utils/sessionStorage').SavedSession) => {
    setIsConnecting(true);
    setConnectionError('Reconnexion en cours...');
    NetworkManager.setTransport('websocket', RELAY_URL);
    // Set localPlayerId BEFORE rejoining to avoid race condition:
    // GAME_START can arrive before rejoinRoom() resolves, causing GameScreen
    // to mount with localPlayerId=null (no HUD buttons, "thinking" state).
    useGameStore.getState().setLocalPlayerId(session.localPlayerId);
    useGameStore.getState().setLocalPlayerInfo(session.playerName, session.playerAvatar);
    setNetworkRole('client', 'client-' + Date.now());
    try {
      await NetworkManager.rejoinRoom(session.roomCode, session.localPlayerId, session.playerName, session.playerAvatar);
      setMode('online_client');
      setConnectionError('');
      saveSession(session);
    } catch (e: any) {
      clearSession();
      setSavedSession(null);
      setConnectionError(e?.message || 'Impossible de reprendre la partie.');
      NetworkManager.setTransport('tcp');
    } finally {
      setIsConnecting(false);
    }
  };

  // ── Auto-rejoin / auto-reclaim: detect saved session on mount ──
  useEffect(() => {
    if (mode !== 'select') {
      // Retour de partie : la connexion est toujours ouverte
      if (mode === 'host') NetworkManager.getLocalIpAddress().then(ip => setHostIp(ip ?? ''));
      return;
    }
    const session = loadSession();
    if (!session) return;
    setSavedSession(session);

    // Check if host intentionally quit - if so, don't auto-rejoin and clear session
    const state = useGameStore.getState();
    if (session.localPlayerId === 'host' && state.intentionalQuit) {
      // Host quit intentionally - clear session so they don't auto-rejoin
      clearSession();
      setSavedSession(null);
      useGameStore.setState({ intentionalQuit: false });
      return;
    }

    if (session.localPlayerId === 'host') {
      // Host refresh: silently try to reclaim the room
      handleHostRejoin(session);
    } else {
      // Client refresh: try to auto-rejoin immediately (like host)
      handleRejoin(session).catch(() => {
        // If auto-rejoin fails, fetch rooms so Reprendre button appears
        fetchLiveRooms();
      });
    }
  }, []);

  const handleApprove = (socketId: string) => {
    NetworkManager.approveJoin(socketId);
    setPendingRequests(prev => prev.filter(r => r.socketId !== socketId));
  };

  const handleReject = (socketId: string) => {
    NetworkManager.rejectJoin(socketId, 'Refusé par l\'hôte');
    setPendingRequests(prev => prev.filter(r => r.socketId !== socketId));
  };

  const handleWatch = async (code: string) => {
    setIsConnecting(true);
    setConnectionError('');
    NetworkManager.setTransport('websocket', RELAY_URL);
    try {
      await NetworkManager.watchRoom(code);
      setNetworkRole('spectator', null);
      setAppScreen('game');
    } catch (e: any) {
      setConnectionError(e?.message || 'Impossible de rejoindre comme spectateur.');
      NetworkManager.setTransport('tcp');
    } finally {
      setIsConnecting(false);
    }
  };

  // Bug fix: reset local UI state when store returns to lobby
  useEffect(() => {
    if (appScreen === 'lobby') {
      const state = useGameStore.getState();
      if (!state.localPlayerId) {
        // Full reset (quit room) - clear session so Reprendre doesn't show old room
        clearSession();
        setSavedSession(null);
        setMode('select');
        setConnectedClients([]);
        setRoomCode('');
        setClientInputRoomCode('');
        setConnectionError('');
        setIsConnecting(false);
        // Also reset intentionalQuit flag if it was set
        if (state.intentionalQuit) {
          useGameStore.setState({ intentionalQuit: false });
        }
      }
      // Always reset ready state on returning to lobby
      setIsLocalReady(false);
    }
  }, [appScreen]);

  // Auto-refresh live rooms when select screen is shown
  useEffect(() => {
    if (mode === 'select') fetchLiveRooms();
  }, [mode]);

  useEffect(() => {
    // Register common network listeners
    NetworkManager.onConnection((clientId) => {
      // Host: assign a stable player ID to the newly connected client
      const assignedPlayerId = `player-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
      setConnectedClients((prev) => [...prev, { socketId: clientId, playerId: assignedPlayerId }]);
      
      // Send the assigned player ID directly to this specific client
      NetworkManager.sendTo(clientId, {
        type: 'ASSIGN_PLAYER_ID',
        payload: { playerId: assignedPlayerId }
      });
    });

    NetworkManager.onDisconnect((clientId) => {
      const storeState = useGameStore.getState();
      const allClients = storeState.connectedClients;
      const client = allClients.find(c => c.socketId === clientId);

      if (clientId !== 'host' && clientId !== 'host_left' && client) {
        if (storeState.appScreen === 'game' && storeState.networkRole === 'host') {
            // Give the client 20s to rejoin before declaring bankruptcy
          const playerId = client.playerId;
          const timer = setTimeout(() => {
            bankruptcyTimers.current.delete(playerId);
            // Defensive: if player reconnected via JOIN_REQUEST (new socketId), skip bankruptcy
            const currentState = useGameStore.getState();
            const isReconnected = currentState.connectedClients.some(c => c.playerId === playerId);
            if (isReconnected) {
              return;
            }
            useGameStore.getState().handleBankruptcy(playerId, null);
          }, 20_000);
          bankruptcyTimers.current.set(playerId, timer);
        }
      }

      setConnectedClients((prev) => prev.filter(c => c.socketId !== clientId));

      if (clientId === 'relay_closed') {
        // Our relay connection dropped (host side) — try to recreate the room
        const { appScreen } = useGameStore.getState();
        if (appScreen === 'lobby') {
          setConnectionError('Connexion relay perdue. Recréation de la room...');
          NetworkManager.setTransport('websocket', RELAY_URL);
          NetworkManager.createRoom(undefined)
            .then((code) => { setRoomCode(code); setConnectionError(''); })
            .catch(() => { setConnectionError('Relay inaccessible. Réessayez.'); setMode('select'); });
        }
        return;
      }

      if (clientId === 'host' || clientId === 'host_left') {
        // We were a client and the host disconnected
        const { appScreen } = useGameStore.getState();
        if (appScreen === 'game') {
          // Give host 60s grace period to refresh/reconnect before showing modal
          startHostGraceTimer();
        } else {
          // In lobby: clear session, show error and go back to select
          clearSession();
          setSavedSession(null);
          NetworkManager.cleanup();
          setConnectionError('Hôte déconnecté - La room a été fermée');
          setMode('select');
        }
      }
    });

    NetworkManager.onMessage((packet, clientId) => {
      // Client: receive our assigned player ID from the host
      if (packet.type === 'ASSIGN_PLAYER_ID') {
        const { playerId } = packet.payload;
        useGameStore.getState().setLocalPlayerId(playerId);
        
        // Register our stable playerId with the relay for reconnection
        const state = useGameStore.getState();
        const rc = NetworkManager.getRoomCode();
        if (rc) NetworkManager.registerPlayerId(rc, playerId);

        // Persist session so page refresh can auto-rejoin
        if (rc) saveSession({ roomCode: rc, localPlayerId: playerId, playerName: state.localPlayerName, playerAvatar: state.localPlayerAvatar });

        NetworkManager.sendMessage({
          type: 'SET_PLAYER_INFO',
          payload: { name: state.localPlayerName, avatar: state.localPlayerAvatar }
        });
        return;
      }

      // Host: receive client's info
      if (packet.type === 'SET_PLAYER_INFO' && clientId) {
        setConnectedClients(prev => prev.map(c => 
          c.socketId === clientId 
            ? { ...c, name: packet.payload.name, avatar: packet.payload.avatar }
            : c
        ));
        return;
      }

      if (packet.type === 'PLAYER_READY' && clientId) {
        setConnectedClients(prev => prev.map(c => 
          c.socketId === clientId ? { ...c, isReady: packet.payload.isReady } : c
        ));
        return;
      }

      const isHost = useGameStore.getState().networkRole === 'host';
      if (isHost) {
        // L'hôte fait autorité : il n'accepte que des demandes, jamais un état
        handleHostRequest(packet, clientId);
      } else if (packet.type === 'GAME_START') {
        // Host is back — cancel any pending disconnect timer
        cancelHostGraceTimer();
        useGameStore.getState().setNetworkStatus('connected');
        syncState(packet.payload);
        setAppScreen('game');
      } else if (packet.type === 'STATE_UPDATE') {
        // Host is back — cancel any pending disconnect timer
        cancelHostGraceTimer();
        useGameStore.getState().setNetworkStatus('connected');
        syncState(packet.payload);
      } else if (packet.type === 'TIMER_UPDATE') {
        // Update timer from host
        useGameStore.getState().setTurnTimeRemaining(packet.payload.turnTimeRemaining);
      } else if (packet.type === 'HOST_REJOINED') {
        // Host came back — cancel grace timer and dismiss disconnect modal if showing
        cancelHostGraceTimer();
        useGameStore.getState().setNetworkStatus('connected');
      }

      if (packet.type === 'ROOM_DISSOLVED' || packet.type === 'ROOM_DELETED') {
        // Room was deleted by host or server - clear session and return to select
        clearSession();
        setSavedSession(null);
        NetworkManager.cleanup();
        setConnectionError('La room a été fermée par l\'hôte');
        setMode('select');
        return;
      }
      
    });

    NetworkManager.onJoinRequest((socketId, playerName, playerAvatar) => {
      console.log(`[Lobby] JOIN REQUEST received: ${playerName} (${socketId})`);
      setPendingRequests(prev => {
        if (prev.find(r => r.socketId === socketId)) return prev;
        return [...prev, { socketId, playerName, playerAvatar }];
      });
    });

    // Host: when a client reconnects, re-send the full state targeted to their new socket
    NetworkManager.onPlayerRejoined((newSocketId, localPlayerId) => {
      // Cancel any pending bankruptcy timer for this player
      const timer = bankruptcyTimers.current.get(localPlayerId);
      if (timer) {
        clearTimeout(timer);
        bankruptcyTimers.current.delete(localPlayerId);
      }
      // Update socketId in connectedClients to new socket (or add back if removed)
      setConnectedClients(prev => {
        const exists = prev.some(c => c.playerId === localPlayerId);
        if (exists) {
          return prev.map(c => c.playerId === localPlayerId ? { ...c, socketId: newSocketId } : c);
        }
        return [...prev, { socketId: newSocketId, playerId: localPlayerId }];
      });

      // Reset consecutive timeouts so they don't get bankrupt on reconnect
      const state = useGameStore.getState();
      const { players: allPlayers, currentPlayerIndex: currentIdx } = state;
      const rejoinedPlayerIdx = allPlayers.findIndex(p => p.id === localPlayerId);
      if (rejoinedPlayerIdx >= 0 && allPlayers[rejoinedPlayerIdx].consecutiveTimeouts > 0) {
        const newPlayers = [...allPlayers];
        newPlayers[rejoinedPlayerIdx] = { ...newPlayers[rejoinedPlayerIdx], consecutiveTimeouts: 0 };
        state.syncState({ players: newPlayers });
      }
      // Restart turn timeout if it's this player's turn
      if (rejoinedPlayerIdx === currentIdx) {
        state.clearTurnTimeout();
        state.startTurnTimeout();
      }

      NetworkManager.sendTo(newSocketId, { type: 'GAME_START', payload: getNetworkSnapshot(useGameStore.getState()) });
    });

    // We DO NOT close the server or disconnect on unmount, 
    // because the network must persist during the GameScreen!
  }, []); 

  const handleHost = async () => {
    setMode('host');
    setNetworkRole('host', 'host');
    try {
      const ip = await NetworkManager.startServer(3000);
      setHostIp(ip);
    } catch (e) {
      setConnectionError('Impossible de démarrer le serveur');
      setMode('select');
    }
  };

  const handleHostRejoin = async (session: import('../utils/sessionStorage').SavedSession) => {
    setIsConnecting(true);
    setConnectionError('Reconnexion hôte en cours...');
    NetworkManager.setTransport('websocket', RELAY_URL);
    setNetworkRole('host', 'host');
    try {
      await NetworkManager.rejoinHost(session.roomCode);
      setRoomCode(session.roomCode);
      NetworkManager._startHostHeartbeat();
      setConnectionError('');
      saveSession(session);
      // If game was already started (persisted in session), restore state and go back to game screen
      if (session.gameStarted) {
        const savedState = loadGameState();
        if (savedState) {
          // If saved during animation, skip to a safe phase — animation can't replay after reconnect
          if (savedState.turnPhase === 'ANIMATING_MOVEMENT') {
            savedState.turnPhase = 'RESOLVING_SPACE';
          }
          useGameStore.getState().syncState(savedState);
          // Restore connectedClients so host knows which players are remote
          if (savedState._connectedClients) {
            setConnectedClients(savedState._connectedClients);
          }
          // Broadcast state to clients so they know host is back and dismiss disconnect modal
          const { _connectedClients, savedAt, ...payload } = savedState;
          NetworkManager.broadcast({ type: 'STATE_UPDATE', payload });
          // If we just skipped animation, resolve the space now
          if (savedState.turnPhase === 'RESOLVING_SPACE') {
            setTimeout(() => useGameStore.getState().resolveSpace(), 100);
          } else if (savedState.turnPhase === 'AUCTION') {
            useGameStore.getState().restartPhaseTimer();
          }
        }
        setAppScreen('game');
      } else {
        setMode('online_host');
      }
    } catch (e: any) {
      // Don't clear session — keep it so user can still delete the room from the list
      setConnectionError(e?.message || 'Impossible de reprendre la room.');
      NetworkManager.setTransport('tcp');
      // Fetch rooms so user can see their room in the list with delete option
      fetchLiveRooms();
    } finally {
      setIsConnecting(false);
    }
  };

  const handleOnlineHost = async () => {
    setIsConnecting(true);
    setConnectionError('');
    NetworkManager.setTransport('websocket', RELAY_URL);
    setNetworkRole('host', 'host');
    try {
      const name = onlineRoomName.trim() || undefined;
      const code = await NetworkManager.createRoom(name);
      setRoomCode(code);
      setMode('online_host');
      // Persist host session for page-refresh recovery
      const hostSecret = NetworkManager.getHostSecret();
      saveSession({ roomCode: code, localPlayerId: 'host', playerName: localPlayerName, playerAvatar: localPlayerAvatar });
      // Save secret separately so it survives session clears (for room deletion from list)
      if (hostSecret) saveHostSecret(code, hostSecret);
    } catch (e) {
      setConnectionError('Impossible de créer la room. Vérifiez votre connexion.');
      NetworkManager.setTransport('tcp');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDeleteRoom = () => {
    if (roomCode) {
      NetworkManager.deleteRoom(roomCode);
      NetworkManager.cleanup();
      setConnectedClients([]);
      setRoomCode('');
      setNetworkRole('local');
      setLocalPlayerId('');
      clearSession();
      setMode('select');
    }
  };

  const handleDeleteRoomFromList = async (targetRoomCode: string) => {
    // Only allow deletion if we have the host secret for this room
    const secret = getHostSecret(targetRoomCode);
    if (!secret) {
      console.warn('[Lobby] No host secret — cannot delete room');
      return;
    }
    try {
      await fetch(`${RELAY_HTTP_URL}/rooms/${targetRoomCode}?secret=${encodeURIComponent(secret)}`, { method: 'DELETE' });
    } catch (e) {
      console.warn('[Lobby] Failed to delete room via HTTP:', e);
    }
    removeHostSecret(targetRoomCode);
    NetworkManager.cleanup();
    clearSession();
    clearGameState();
    setSavedSession(null);
    // Refresh room list
    fetchLiveRooms();
  };

  const handleOnlineJoin = async () => {
    const code = clientInputRoomCode.trim().toUpperCase();
    if (!code) return;
    setIsConnecting(true);
    setConnectionError('En attente d\'approbation de l\'hôte...');
    NetworkManager.setTransport('websocket', RELAY_URL);
    try {
      await NetworkManager.joinRoom(code, localPlayerName, localPlayerAvatar);
      setMode('online_client');
      const playerId = useGameStore.getState().localPlayerId;
      setNetworkRole('client', 'client-' + Date.now());
      setConnectionError('');
      // Persist session for page refresh recovery
      if (playerId) saveSession({ roomCode: code, localPlayerId: playerId, playerName: localPlayerName, playerAvatar: localPlayerAvatar });
    } catch (e: any) {
      setConnectionError(e?.message || 'Connexion impossible. Vérifiez le code.');
      NetworkManager.setTransport('tcp');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleCopyRoomCode = () => {
    Clipboard.setString(roomCode);
    setRoomCodeCopied(true);
    setTimeout(() => setRoomCodeCopied(false), 2000);
  };

  const handleJoin = async () => {
    if (!clientInputIp) return;
    setIsConnecting(true);
    setConnectionError('');
    try {
      await NetworkManager.connectToServer(clientInputIp, 3000);
      setMode('client');
      setNetworkRole('client', 'client-' + Date.now()); // Unique local ID
    } catch (e) {
      setConnectionError('Connexion impossible. Vérifiez l\'IP.');
    } finally {
      setIsConnecting(false);
    }
  };

  const startGame = () => {
    // Host's own player ID
    const hostPlayerId = 'host';
    setLocalPlayerId(hostPlayerId);

    // Create initial players. Host + connected clients + bots.
    const playersSetup: {id: string, name: string, avatar: string, isBot: boolean}[] = [
      { id: hostPlayerId, name: localPlayerName, avatar: localPlayerAvatar, isBot: false },
      ...connectedClients.map((c, i) => ({ 
        id: c.playerId, 
        name: c.name || `Joueur ${i + 2}`, 
        avatar: c.avatar || 'lemur-madagascar', 
        isBot: false 
      }))
    ];
    
    // Add bots up to botCount (but cap at 8 total)
    const maxBots = Math.min(botCount, 8 - playersSetup.length);
    const botNames = getRandomBotNames(maxBots);
    const botTokens = pickBotTokens(maxBots, playersSetup.map(p => p.avatar));
    for (let i = 0; i < maxBots; i++) {
      playersSetup.push({ 
        id: `bot-${playersSetup.length}`, 
        name: botNames[i], 
        avatar: botTokens[i], 
        isBot: true 
      });
    }

    // Ensure minimum 2 players
    if (playersSetup.length < 2) {
      const fillName = getRandomBotNames(1)[0];
      playersSetup.push({ id: 'bot-fill', name: fillName, avatar: pickBotTokens(1, [localPlayerAvatar])[0], isBot: true });
    }

    initGame(playersSetup);
    
    // Broadcast GAME_START with full initial state to all connected clients
    NetworkManager.broadcast({ type: 'GAME_START', payload: getNetworkSnapshot(useGameStore.getState()) });
    NetworkManager.notifyGameStart();

    // Mark game as started in session for page-refresh recovery
    const sess = loadSession();
    if (sess) saveSession({ ...sess, gameStarted: true });

    setAppScreen('game');
  };

  // Max bots for host mode depends on connected clients
  const maxBotsForHost = 8 - 1 - connectedClients.length; // 8 - host - clients
  const minBotsForHost = Math.max(0, 1 - connectedClients.length); // ensure >= 2 total

  const handleStartSolo = async () => {
    if (await readJson(TUTORIAL_KEY)) startSolo();
    else setHelp('first');
  };

  const closeHelp = () => {
    const startAfter = help === 'first';
    setHelp('none');
    writeJson(TUTORIAL_KEY, true);
    if (startAfter) startSolo();
  };

  const startSolo = () => {
    setMode('host');
    setNetworkRole('local');
    setLocalPlayerId(SOLO_PLAYER_ID);
    const playersSetup: {id: string, name: string, avatar: string, isBot: boolean}[] = [
      { id: SOLO_PLAYER_ID, name: localPlayerName, avatar: localPlayerAvatar, isBot: false },
    ];
    const botNames = getRandomBotNames(botCount);
    const botTokens = pickBotTokens(botCount, [localPlayerAvatar]);
    for (let i = 0; i < botCount; i++) {
      playersSetup.push({ 
        id: `b${i + 1}`, 
        name: botNames[i], 
        avatar: botTokens[i], 
        isBot: true 
      });
    }
    initGame(playersSetup); 
    setAppScreen('game'); 
  };

  // ── Win condition sub-selector (shared) ──
  const WinOptions = () => (
    <View style={styles.winBlock}>
      <Text style={styles.sectionLabel}>Condition de victoire</Text>
      <View style={styles.chipRow}>
        {(['last_standing', 'fortune_limit', 'chrono'] as const).map(t => (
          <TouchableOpacity
            key={t}
            style={[styles.chip, winCondition.type === t && styles.chipActive]}
            onPress={() => setWinCondition(
              t === 'fortune_limit' ? { type: 'fortune_limit', amount: 10000 }
              : t === 'chrono' ? { type: 'chrono', durationMs: 30 * 60 * 1000 }
              : { type: 'last_standing' }
            )}
          >
            <Text style={[styles.chipText, winCondition.type === t && styles.chipTextActive]}>
              <Icon
                name={t === 'last_standing' ? 'crown' : t === 'fortune_limit' ? 'cash-multiple' : 'timer-outline'}
                size={14}
                color={winCondition.type === t ? COLORS.ink : COLORS.textSecondary}
              />
              {t === 'last_standing' ? ' Dernier' : t === 'fortune_limit' ? ' Fortune' : ' Chrono'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {winCondition.type === 'fortune_limit' && (
        <View style={styles.chipRow}>
          {[5000, 10000, 20000, 50000].map(amt => (
            <TouchableOpacity
              key={amt}
              style={[styles.chip, winCondition.amount === amt && styles.chipActive]}
              onPress={() => setWinCondition({ type: 'fortune_limit', amount: amt })}
            >
              <Text style={[styles.chipText, winCondition.amount === amt && styles.chipTextActive]}>{(amt/1000).toFixed(0)}k AR</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      {winCondition.type === 'chrono' && (
        <View style={styles.chipRow}>
          {[15, 30, 45, 60].map(min => (
            <TouchableOpacity
              key={min}
              style={[styles.chip, winCondition.durationMs === min * 60000 && styles.chipActive]}
              onPress={() => setWinCondition({ type: 'chrono', durationMs: min * 60000 })}
            >
              <Text style={[styles.chipText, winCondition.durationMs === min * 60000 && styles.chipTextActive]}>{min} min</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );

  // ── Bot stepper (shared) ──
  const BotStepper = ({ min, max }: { min: number; max: number }) => (
    max > 0 ? (
      <View style={styles.botRow}>
        <Text style={styles.sectionLabel}>Bots</Text>
        <View style={styles.stepperInline}>
          <TouchableOpacity style={[styles.stepBtn, botCount <= min && styles.stepBtnDisabled]} onPress={() => setBotCount(Math.max(min, botCount - 1))} disabled={botCount <= min}>
            <Text style={styles.stepBtnText}>−</Text>
          </TouchableOpacity>
          <Text style={styles.stepVal}>{botCount}</Text>
          <TouchableOpacity style={[styles.stepBtn, botCount >= max && styles.stepBtnDisabled]} onPress={() => setBotCount(Math.min(max, botCount + 1))} disabled={botCount >= max}>
            <Text style={styles.stepBtnText}>+</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.stepHint}>{1 + connectedClients.length + botCount} joueurs</Text>
      </View>
    ) : null
  );

  // Helper : résout l'image PNG d'un token ou retourne null (fallback emoji)
  const getTokenImage = (avatar?: string) => (avatar && TOKEN_IMAGES[avatar]) || null;

  // ── Player slot card (shared) ──
  const PlayerSlot = ({ avatar, name, role, waiting, isReady }: { avatar?: string; name?: string; role?: string; waiting?: boolean; isReady?: boolean }) => {
    const img = avatar ? getTokenImage(avatar) : null;
    return (
      <View style={waiting ? styles.playerSlotWaiting : styles.playerSlot}>
        {waiting
          ? <Icon name="timer-sand" style={styles.slotAvatar} />
          : img
            ? <Image source={img} style={styles.slotAvatarImage} />
            : <Icon name="account" style={styles.slotAvatar} />
        }
        <View style={{ flex: 1 }}>
          <Text style={styles.slotName}>{waiting ? 'En attente…' : name || 'Joueur'}</Text>
          {!waiting && <Text style={styles.slotRole}>{role}</Text>}
        </View>
        {!waiting && isReady && (
          <View style={styles.slotReady}>
            <Icon name="check" style={styles.slotReadyText} />
          </View>
        )}
      </View>
    );
  };

  const handleBackPress = () => {
    if (mode === 'host') {
      NetworkManager.closeServer();
      setMode('select');
    } else if (mode === 'client') {
      NetworkManager.disconnect();
      setMode('select');
    } else if (mode === 'online_host') {
      NetworkManager.cleanup();
      setConnectedClients([]);
      setRoomCode('');
      setMode('select');
    } else if (mode === 'online_client') {
      clearSession();
      setSavedSession(null);
      NetworkManager.cleanup();
      setMode('select');
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <HowToPlay visible={help !== 'none'} onClose={closeHelp} doneLabel={help === 'first' ? 'Jouer' : 'Compris'} />
      {mode !== 'select' && (
        <TouchableOpacity style={styles.backBtn} accessibilityLabel="Retour" onPress={handleBackPress} activeOpacity={0.7}>
          <Icon name="arrow-left" style={styles.backBtnText} />
        </TouchableOpacity>
      )}

      {/* ════════════════════════ SELECT ════════════════════════ */}
      {mode === 'select' && (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

          <LambaBand />
          {/* ── HEADER : Logo ── */}
          <View style={styles.logoBlock}>
            <LogoLemur width={120} height={120} />
            <Text style={styles.mainTitle}>MADAPOLY</Text>
            <Text style={styles.subTitle}>Ariary Luxe Edition</Text>
            <TouchableOpacity style={styles.helpBtn} onPress={() => setHelp('menu')} activeOpacity={0.7}>
              <Text style={styles.helpBtnText}><Icon name="help-circle" size={15} color={COLORS.gold} /> Comment jouer</Text>
            </TouchableOpacity>
          </View>

          {connectionError ? <Text style={styles.errorText}>{connectionError}</Text> : null}

          <View style={styles.content}>

            {/* ── PARTIE SAUVEGARDÉE ── */}
            {soloSave && (
              <TouchableOpacity style={styles.resumeCard} onPress={() => resumeSoloGame(soloSave)} activeOpacity={0.8}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.resumeTitle}>Reprendre la partie solo</Text>
                  <Text style={styles.resumeMeta}>{describeSave(soloSave)}</Text>
                </View>
                <Icon name="play" style={styles.resumeIcon} />
              </TouchableOpacity>
            )}

            {/* ── IDENTITÉ ── */}
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Votre nom</Text>
              <View style={styles.inputContainer}>
                <TextInput
                  style={styles.nameInput}
                  value={localPlayerName}
                  onChangeText={(t) => setLocalPlayerInfo(t, localPlayerAvatar)}
                  placeholder="Votre pseudo"
                  placeholderTextColor={COLORS.textMuted}
                  maxLength={12}
                />
              </View>
              
              <Text style={styles.sectionLabel}>Votre pion</Text>
              <ScrollView 
                horizontal 
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.tokenScrollContainer}
              >
                {TOKENS.map(tok => (
                  <TouchableOpacity
                    key={tok.id}
                    style={[styles.tokenBtn, localPlayerAvatar === tok.id && styles.tokenBtnActive]}
                    onPress={() => setLocalPlayerInfo(localPlayerName, tok.id)}
                    activeOpacity={0.7}
                  >
                    <Image source={tok.image} style={styles.tokenImage} />
                    <Text style={[styles.tokenLabel, localPlayerAvatar === tok.id && styles.tokenLabelActive]}>{tok.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            {/* ── MODES ── */}
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Mode de jeu</Text>
              <View style={styles.modeCards}>

                {/* SOLO */}
                <View style={styles.modeCard}>
                  <TouchableOpacity style={styles.modeCardHeader} onPress={() => toggleMode('solo')} activeOpacity={0.8}>
                    <Icon name="home" style={styles.modeIcon} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.modeTitle}>Solo</Text>
                      <Text style={styles.modeDesc}>Contre les bots</Text>
                    </View>
                    <Icon name={expandedMode === 'solo' ? 'chevron-up' : 'chevron-right'} style={styles.modeChevron} />
                  </TouchableOpacity>
                  {expandedMode === 'solo' && (
                    <View style={styles.modeBody}>
                      <WinOptions />
                      <BotStepper min={1} max={7} />
                      <TouchableOpacity style={styles.launchBtn} onPress={handleStartSolo}>
                        <Text style={styles.launchBtnText}>{soloSave ? 'Nouvelle partie' : 'Jouer'}</Text>
                      </TouchableOpacity>
                      {soloSave && <Text style={styles.saveHint}>Remplace la partie sauvegardée</Text>}
                    </View>
                  )}
                </View>

                {/* LAN — mobile only */}
                {Platform.OS !== 'web' && (
                  <View style={styles.modeCard}>
                    <TouchableOpacity style={styles.modeCardHeader} onPress={() => toggleMode('lan')} activeOpacity={0.8}>
                      <Icon name="wifi" style={styles.modeIcon} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.modeTitle}>Local Wi-Fi</Text>
                        <Text style={styles.modeDesc}>Même réseau</Text>
                      </View>
                      <Icon name={expandedMode === 'lan' ? 'chevron-up' : 'chevron-right'} style={styles.modeChevron} />
                    </TouchableOpacity>
                    {expandedMode === 'lan' && (
                      <View style={styles.modeBody}>
                        <TouchableOpacity style={styles.launchBtn} onPress={handleHost}>
                          <Text style={styles.launchBtnText}>Héberger</Text>
                        </TouchableOpacity>
                        <View style={styles.separator} />
                        <TextInput
                          style={styles.codeInput}
                          placeholder="192.168.1.15"
                          placeholderTextColor={COLORS.textMuted}
                          value={clientInputIp}
                          onChangeText={setClientInputIp}
                          keyboardType="numbers-and-punctuation"
                          autoCapitalize="none"
                          autoCorrect={false}
                        />
                        <TouchableOpacity style={[styles.launchBtn, styles.launchBtnSecondary]} onPress={handleJoin} disabled={isConnecting}>
                          {isConnecting ? <ActivityIndicator color="#FFF" size="small" /> : <Text style={[styles.launchBtnText, styles.launchBtnTextLight]}>Rejoindre</Text>}
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                )}

                {/* EN LIGNE */}
                <View style={styles.modeCard}>
                  <TouchableOpacity style={styles.modeCardHeader} onPress={() => toggleMode('online')} activeOpacity={0.8}>
                    <Icon name="earth" style={styles.modeIcon} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.modeTitle}>En Ligne</Text>
                      <Text style={styles.modeDesc}>Partout dans le monde</Text>
                    </View>
                    <Icon name={expandedMode === 'online' ? 'chevron-up' : 'chevron-right'} style={styles.modeChevron} />
                  </TouchableOpacity>
                  {expandedMode === 'online' && (
                    <View style={styles.modeBody}>
                      <TextInput
                        style={styles.codeInput}
                        placeholder="Nom de la room (optionnel)"
                        placeholderTextColor={COLORS.textMuted}
                        value={onlineRoomName}
                        onChangeText={setOnlineRoomName}
                        maxLength={32}
                        autoCorrect={false}
                      />
                      <WinOptions />
                      <TouchableOpacity style={styles.launchBtn} onPress={handleOnlineHost} disabled={isConnecting}>
                        {isConnecting ? <ActivityIndicator color="#FFF" size="small" /> : <Text style={styles.launchBtnText}>Créer une partie</Text>}
                      </TouchableOpacity>
                      {isConnecting && <Text style={styles.hintText}>Connexion au serveur… (~30s la 1ère fois)</Text>}
                      <View style={styles.separator} />
                      <TextInput
                        style={styles.codeInput}
                        placeholder="Code (ex: TANA-4892)"
                        placeholderTextColor={COLORS.textMuted}
                        value={clientInputRoomCode}
                        onChangeText={setClientInputRoomCode}
                        autoCapitalize="characters"
                        autoCorrect={false}
                      />
                      <TouchableOpacity style={[styles.launchBtn, styles.launchBtnSecondary]} onPress={handleOnlineJoin} disabled={isConnecting}>
                        {isConnecting ? <ActivityIndicator color="#FFF" size="small" /> : <Text style={[styles.launchBtnText, styles.launchBtnTextLight]}>Rejoindre</Text>}
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

              </View>
            </View>

            {/* ── PARTIES EN COURS ── */}
            <View style={styles.section}>
              <View style={styles.liveHeader}>
                <Text style={styles.sectionLabel}>Parties en cours</Text>
                <TouchableOpacity onPress={fetchLiveRooms} disabled={isFetchingRooms} style={styles.refreshBtn} accessibilityLabel="Actualiser">
                  {isFetchingRooms
                    ? <ActivityIndicator size="small" color={COLORS.primary} />
                    : <Icon name="refresh" style={styles.refreshBtnText} />}
                </TouchableOpacity>
              </View>
              {liveRooms.length === 0 ? (
                <Text style={styles.hintText}>Aucune partie en cours</Text>
              ) : liveRooms.map(room => (
                <View key={room.roomCode} style={styles.liveRow}>
                  <View style={styles.liveRowTop}>
                    <View style={{ flex: 1 }}>
                      {room.roomName ? <Text style={styles.liveRoomName}>{room.roomName}</Text> : null}
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                        <Text style={styles.liveCode}>{room.roomCode}</Text>
                        <Text style={styles.liveMeta}>•</Text>
                        <Text style={styles.liveMeta}>{`${room.playerCount} joueur${room.playerCount > 1 ? 's' : ''}`}</Text>
                      </View>
                    </View>
                    <View style={[styles.badge, room.status === 'lobby' ? styles.badgeLobby : styles.badgePlaying]}>
                      <Text style={styles.badgeText}>{room.status === 'lobby' ? 'Lobby' : 'En cours'}</Text>
                    </View>
                  </View>

                  <View style={styles.liveRowActions}>
                    {savedSession?.roomCode === room.roomCode && (
                      <TouchableOpacity style={[styles.joinBtn, { backgroundColor: COLORS.madaGreen }]} disabled={isConnecting} onPress={() => savedSession!.localPlayerId === 'host' ? handleHostRejoin(savedSession!) : handleRejoin(savedSession!)}>
                        <Text style={styles.joinBtnText}>Reprendre</Text>
                      </TouchableOpacity>
                    )}
                    {room.status === 'lobby' && savedSession?.roomCode !== room.roomCode && (
                      <TouchableOpacity style={styles.joinBtn} disabled={isConnecting} onPress={async () => {
                        setClientInputRoomCode(room.roomCode);
                        setIsConnecting(true);
                        setConnectionError('En attente d\'approbation de l\'hôte...');
                        NetworkManager.setTransport('websocket', RELAY_URL);
                        try {
                          await NetworkManager.joinRoom(room.roomCode, localPlayerName, localPlayerAvatar);
                          setMode('online_client');
                          const playerId = useGameStore.getState().localPlayerId;
                          setNetworkRole('client', 'client-' + Date.now());
                          setConnectionError('');
                          if (playerId) saveSession({ roomCode: room.roomCode, localPlayerId: playerId, playerName: localPlayerName, playerAvatar: localPlayerAvatar });
                        } catch (e: any) {
                          setConnectionError(e?.message || 'Connexion impossible.');
                          NetworkManager.setTransport('tcp');
                        } finally { setIsConnecting(false); }
                      }}>
                        <Text style={styles.joinBtnText}>Rejoindre</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity style={styles.watchBtn} onPress={() => handleWatch(room.roomCode)} disabled={isConnecting}>
                      <Text style={styles.watchBtnText}><Icon name="eye" size={14} /> Regarder</Text>
                    </TouchableOpacity>
                    <View style={{ flex: 1 }} />
                    {getHostSecret(room.roomCode) && (
                      <TouchableOpacity style={styles.deleteBtn} accessibilityLabel="Supprimer" onPress={() => handleDeleteRoomFromList(room.roomCode)} disabled={isConnecting}>
                        <Icon name="close" style={styles.deleteBtnText} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))}
            </View>

          </View>
        </ScrollView>
      )}

      {/* ════════════════════════ HOST (LAN) ════════════════════════ */}
      {mode === 'host' && (
        <ScrollView contentContainerStyle={styles.pageScrollCenter} showsVerticalScrollIndicator={false}>
          <View style={styles.logoBlock}>
            <LogoLemur width={90} height={90} />
            <Text style={styles.mainTitleSmall}>MADAPOLY</Text>
            <Text style={styles.subTitleSmall}>Ariary Luxe Edition</Text>
          </View>
          <View style={styles.content}>
            <Text style={[styles.pageTitle, { marginTop: 10 }]}>Héberger — LAN</Text>
            <Text style={styles.ipText}>{hostIp || '…'}</Text>
            <Text style={styles.hintText}>Partagez cette IP avec vos amis</Text>
            <View style={styles.playerCardsList}>
              <PlayerSlot avatar={localPlayerAvatar} name={localPlayerName} role="Hôte" isReady={true} />
              {connectedClients.length === 0
                ? <PlayerSlot waiting />
                : connectedClients.map((c, i) => <PlayerSlot key={c.socketId} avatar={c.avatar} name={c.name || `Joueur ${i+2}`} role="Client" isReady={c.isReady} />)}
            </View>
            <BotStepper min={Math.max(0, 1 - connectedClients.length)} max={8 - 1 - connectedClients.length} />
            <TouchableOpacity 
              style={[styles.launchBtn, { marginTop: 24, width: '100%' }, connectedClients.length > 0 && !connectedClients.every(c => c.isReady) && { opacity: 0.5 }]} 
              onPress={startGame}
              disabled={connectedClients.length > 0 && !connectedClients.every(c => c.isReady)}
            >
              <Text style={styles.launchBtnText}>
                {connectedClients.length === 0 ? 'LANCER AVEC BOTS' : connectedClients.every(c => c.isReady) ? 'LANCER' : 'ATTENTE DES JOUEURS'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}

      {/* ════════════════════════ CLIENT (LAN) ════════════════════════ */}
      {mode === 'client' && (
        <ScrollView contentContainerStyle={styles.pageScrollCenter} showsVerticalScrollIndicator={false}>
          <View style={styles.logoBlock}>
            <LogoLemur width={90} height={90} />
            <Text style={styles.mainTitleSmall}>MADAPOLY</Text>
            <Text style={styles.subTitleSmall}>Ariary Luxe Edition</Text>
          </View>
          <View style={styles.content}>
            <Text style={[styles.pageTitle, { marginTop: 10 }]}>Connecté à {clientInputIp}</Text>
            <PlayerSlot avatar={localPlayerAvatar} name={localPlayerName} role="Connecté" isReady={isLocalReady} />
            
            {!isLocalReady ? (
              <TouchableOpacity 
                style={[styles.launchBtn, { marginTop: 30 }]} 
                onPress={() => {
                  setIsLocalReady(true);
                  NetworkManager.sendMessage({ type: 'PLAYER_READY', payload: { isReady: true } });
                }}
              >
                <Text style={styles.launchBtnText}>JE SUIS PRÊT</Text>
              </TouchableOpacity>
            ) : (
              <>
                <ActivityIndicator size="large" color={COLORS.primary} style={{ marginVertical: 30 }} />
                <Text style={styles.waitText}>En attente de l'hôte…</Text>
              </>
            )}
          </View>
        </ScrollView>
      )}

      {/* ════════════════════════ ONLINE HOST ════════════════════════ */}
      {mode === 'online_host' && (
        <ScrollView contentContainerStyle={styles.pageScrollCenter} showsVerticalScrollIndicator={false}>
          <View style={styles.logoBlock}>
            <LogoLemur width={90} height={90} />
            <Text style={styles.mainTitleSmall}>MADAPOLY</Text>
            <Text style={styles.subTitleSmall}>Ariary Luxe Edition</Text>
          </View>
          <View style={styles.content}>
            {onlineRoomName.trim() ? <Text style={styles.roomNameBadge}>"{onlineRoomName.trim()}"</Text> : null}
            <Text style={styles.sectionLabel}>CODE DE LA ROOM</Text>
            <Text style={styles.roomCode}>{roomCode}</Text>
            <TouchableOpacity style={styles.copyBtn} onPress={handleCopyRoomCode}>
              <Text style={styles.copyBtnText}>{roomCodeCopied ? 'Copié !' : 'Copier'}</Text>
            </TouchableOpacity>
            <Text style={styles.hintText}>Partagez ce code avec vos amis</Text>

            <Text style={[styles.sectionLabel, { marginTop: 20 }]}>JOUEURS</Text>
            <View style={styles.playerCardsList}>
              <PlayerSlot avatar={localPlayerAvatar} name={localPlayerName} role="Hôte" isReady={true} />
              {connectedClients.length === 0
                ? <PlayerSlot waiting />
                : connectedClients.map((c, i) => <PlayerSlot key={c.socketId} avatar={c.avatar} name={c.name || `Joueur ${i+2}`} role="En ligne" isReady={c.isReady} />)}
            </View>

            <BotStepper min={Math.max(0, 1 - connectedClients.length)} max={8 - 1 - connectedClients.length} />

            {pendingRequests.length > 0 && (
              <View style={styles.pendingBlock}>
                <Text style={styles.pendingTitle}>Demandes en attente</Text>
                {pendingRequests.map(req => {
                  const img = req.playerAvatar ? getTokenImage(req.playerAvatar) : null;
                  return (
                    <View key={req.socketId} style={styles.pendingRow}>
                      {img ? (
                        <Image source={img} style={styles.pendingAvatarImage} />
                      ) : (
                        <Icon name="account" style={styles.pendingAvatar} />
                      )}
                      <Text style={styles.pendingName}>{req.playerName}</Text>
                      <TouchableOpacity style={styles.approveBtn} accessibilityLabel="Accepter" onPress={() => handleApprove(req.socketId)}>
                        <Icon name="check" style={styles.approveBtnText} />
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.rejectBtn} accessibilityLabel="Refuser" onPress={() => handleReject(req.socketId)}>
                        <Icon name="close" style={styles.rejectBtnText} />
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            )}

            <TouchableOpacity 
              style={[styles.launchBtn, { marginTop: 24, width: '100%' }, connectedClients.length > 0 && !connectedClients.every(c => c.isReady) && { opacity: 0.5 }]} 
              onPress={startGame}
              disabled={connectedClients.length > 0 && !connectedClients.every(c => c.isReady)}
            >
              <Text style={styles.launchBtnText}>
                {connectedClients.length === 0 ? 'LANCER AVEC BOTS' : connectedClients.every(c => c.isReady) ? 'LANCER' : 'ATTENTE DES JOUEURS'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.deleteRoomBtn} onPress={handleDeleteRoom}>
              <Text style={styles.deleteRoomBtnText}>SUPPRIMER LA ROOM</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}

      {/* ════════════════════════ ONLINE CLIENT ════════════════════════ */}
      {mode === 'online_client' && (
        <ScrollView contentContainerStyle={styles.pageScrollCenter} showsVerticalScrollIndicator={false}>
          <View style={styles.logoBlock}>
            <LogoLemur width={90} height={90} />
            <Text style={styles.mainTitleSmall}>MADAPOLY</Text>
            <Text style={styles.subTitleSmall}>Ariary Luxe Edition</Text>
          </View>
          <View style={styles.content}>
            <Text style={[styles.pageTitle, { marginTop: 10 }]}>ROOM : {clientInputRoomCode.toUpperCase()}</Text>
            <PlayerSlot avatar={localPlayerAvatar} name={localPlayerName} role="Connecté" isReady={isLocalReady} />
            
            {!isLocalReady ? (
              <TouchableOpacity 
                style={[styles.launchBtn, { marginTop: 30 }]} 
                onPress={() => {
                  setIsLocalReady(true);
                  NetworkManager.sendMessage({ type: 'PLAYER_READY', payload: { isReady: true } });
                }}
              >
                <Text style={styles.launchBtnText}>JE SUIS PRÊT</Text>
              </TouchableOpacity>
            ) : (
              <>
                <ActivityIndicator size="large" color={COLORS.primary} style={{ marginVertical: 30 }} />
                <Text style={styles.waitText}>En attente de l'hôte…</Text>
              </>
            )}
          </View>
        </ScrollView>
      )}

    </SafeAreaView>
  );
};

// ─────────────────────────────────────────
// STYLES — couleurs dans styles/theme.ts
// ─────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, alignItems: 'center', paddingBottom: 60 },
  content: { width: '90%', maxWidth: 480, alignItems: 'center' },
  pageCenter: { flex: 1, justifyContent: 'center', alignItems: 'center', width: '100%' },
  pageScrollCenter: { flexGrow: 1, alignItems: 'center', paddingVertical: 40 },

  // ── Logo Header ──
  logoBlock: { alignItems: 'center', paddingTop: 40, paddingBottom: 20 },
  mainTitle: { fontSize: 46, fontFamily: 'LilitaOne_400Regular', color: COLORS.white, letterSpacing: 2, marginTop: 6 },
  subTitle: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: COLORS.gold, marginTop: 2 },
  mainTitleSmall: { fontSize: 24, fontFamily: 'LilitaOne_400Regular', color: COLORS.white, letterSpacing: 2, marginTop: 8 },
  subTitleSmall: { fontSize: 11, fontFamily: 'Inter_700Bold', color: COLORS.success, letterSpacing: 1, marginTop: 2, textTransform: 'uppercase' },
  titleRowSmall: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 20 },
  titleMada: { fontSize: 42, fontFamily: 'LilitaOne_400Regular', color: COLORS.madaWhite, letterSpacing: 2 },
  titlePoly: { fontSize: 42, fontFamily: 'LilitaOne_400Regular', color: COLORS.madaRed, letterSpacing: 2 },

  // ── Section ──
  section: { width: '100%', marginBottom: 16 },
  sectionLabel: { fontSize: 12, fontFamily: 'Inter_700Bold', color: COLORS.textSecondary, marginBottom: 8 },

  // ── Identity ──
  inputContainer: { width: '100%', marginBottom: 16 },
  nameInput: {
    width: '100%', backgroundColor: COLORS.surface,
    borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14,
    fontFamily: 'Inter_700Bold', fontSize: 16, color: COLORS.text,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
  },
  tokenScrollContainer: { gap: 12, paddingBottom: 8 },
  tokenBtn: {
    width: 68, alignItems: 'center', paddingVertical: 10,
    borderRadius: 14, backgroundColor: COLORS.surface,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
  },
  tokenBtnActive: { 
    borderColor: COLORS.gold,
    backgroundColor: COLORS.surfaceAlt,
  },
  tokenImage: { width: 38, height: 38, resizeMode: 'contain' },
  tokenLabel: { fontSize: 10, fontFamily: 'Inter_600SemiBold', color: COLORS.textMuted, marginTop: 6, textAlign: 'center' },
  tokenLabelActive: { color: COLORS.gold },

  // ── Mode Cards ──
  modeCards: { gap: 12 },
  modeCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
  },
  modeCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 },
  modeBody: { paddingHorizontal: 18, paddingBottom: 18, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' },
  modeIcon: { fontSize: 28, color: COLORS.gold },
  modeTitle: { fontSize: 18, fontFamily: 'LilitaOne_400Regular', color: COLORS.white },
  modeDesc: { fontSize: 12, fontFamily: 'Inter_400Regular', color: COLORS.textMuted, marginTop: 2 },
  modeChevron: { fontSize: 24, color: COLORS.textSecondary },

  // ── Win condition block ──
  winBlock: { marginTop: 12, marginBottom: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  chip: {
    paddingHorizontal: 11, paddingVertical: 6, borderRadius: 20,
    backgroundColor: COLORS.surfaceAlt, borderWidth: 1, borderColor: COLORS.surfaceBorder,
  },
  chipActive: { backgroundColor: COLORS.gold, borderColor: COLORS.gold },
  chipText: { fontSize: 13, fontFamily: 'Inter_700Bold', color: COLORS.textSecondary },
  chipTextActive: { color: COLORS.ink },

  // ── Bot row ──
  botRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' },
  stepperInline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS.madaGreen, justifyContent: 'center', alignItems: 'center' },
  stepBtnDisabled: { backgroundColor: COLORS.surfaceBorder },
  stepBtnText: { color: COLORS.white, fontSize: 18, fontFamily: 'LilitaOne_400Regular' },
  stepVal: { color: COLORS.text, fontSize: 20, fontFamily: 'LilitaOne_400Regular', minWidth: 26, textAlign: 'center' },
  stepHint: { color: COLORS.textMuted, fontSize: 11, fontFamily: 'Inter_400Regular' },

  // ── Launch button ──
  launchBtn: {
    width: '100%', paddingVertical: 14, borderRadius: 14,
    backgroundColor: COLORS.gold, alignItems: 'center',
    borderBottomWidth: 4, borderBottomColor: COLORS.goldDark,
  },
  launchBtnSecondary: { backgroundColor: COLORS.primary, borderBottomColor: COLORS.primaryDark },
  launchBtnText: { color: COLORS.ink, fontFamily: 'LilitaOne_400Regular', fontSize: 18, letterSpacing: 1 },
  launchBtnTextLight: { color: COLORS.white },

  separator: { height: 1, backgroundColor: COLORS.surfaceBorder, marginVertical: 14 },
  codeInput: {
    width: '100%', backgroundColor: COLORS.surfaceAlt,
    borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11,
    fontFamily: 'Inter_700Bold', fontSize: 15, color: COLORS.text,
    borderWidth: 1, borderColor: COLORS.surfaceBorder, marginBottom: 10,
    textAlign: 'center', letterSpacing: 1,
  },

  // ── Live rooms ──
  liveHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  refreshBtn: { padding: 6 },
  refreshBtnText: { color: COLORS.primary, fontSize: 22, fontFamily: 'Inter_700Bold' },
  liveRow: {
    backgroundColor: COLORS.surface, borderRadius: 16,
    padding: 16, marginBottom: 12,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)',
  },
  liveRowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 },
  liveRoomName: { color: COLORS.white, fontFamily: 'LilitaOne_400Regular', fontSize: 16, letterSpacing: 0.5 },
  liveCode: { color: COLORS.success, fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 1 },
  liveMeta: { color: COLORS.textMuted, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  badge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, alignSelf: 'flex-start' },
  badgeLobby: { backgroundColor: 'rgba(34,197,94,0.15)', borderWidth: 1, borderColor: 'rgba(34,197,94,0.3)' },
  badgePlaying: { backgroundColor: 'rgba(239,68,68,0.15)', borderWidth: 1, borderColor: 'rgba(239,68,68,0.3)' },
  badgeText: { color: COLORS.white, fontFamily: 'Inter_700Bold', fontSize: 10, textTransform: 'uppercase' },
  
  liveRowActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  joinBtn: { backgroundColor: COLORS.madaGreen, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, shadowColor: COLORS.madaGreen, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4, elevation: 3 },
  joinBtnText: { color: COLORS.white, fontFamily: 'LilitaOne_400Regular', fontSize: 13, letterSpacing: 1 },
  watchBtn: { backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  watchBtnText: { color: COLORS.textSecondary, fontFamily: 'Inter_700Bold', fontSize: 13 },
  deleteBtn: { backgroundColor: 'rgba(239,68,68,0.1)', borderRadius: 10, width: 36, height: 36, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: 'rgba(239,68,68,0.3)' },
  deleteBtnText: { color: COLORS.danger, fontFamily: 'LilitaOne_400Regular', fontSize: 14 },

  // ── Inner game pages (host/client/waiting) ──
  pageTitle: { fontSize: 22, fontFamily: 'LilitaOne_400Regular', color: COLORS.text, marginBottom: 20 },
  ipText: { fontSize: 36, fontFamily: 'LilitaOne_400Regular', color: COLORS.gold, letterSpacing: 2, marginVertical: 8 },
  playerCardsList: { width: '100%', gap: 8, marginBottom: 16 },
  playerSlot: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: COLORS.surface, borderRadius: 14, padding: 12,
    borderWidth: 1, borderColor: COLORS.surfaceBorder,
  },
  playerSlotWaiting: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: COLORS.backgroundAlt, borderRadius: 14, padding: 12,
    borderWidth: 1, borderColor: COLORS.surfaceBorder, borderStyle: 'dashed',
  },
  slotAvatar: { fontSize: 26 },
  slotAvatarImage: { width: 36, height: 36, resizeMode: 'contain' },
  slotName: { color: COLORS.text, fontFamily: 'Inter_700Bold', fontSize: 15 },
  slotRole: { color: COLORS.textMuted, fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 1 },
  slotReady: { width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(34,197,94,0.15)', borderWidth: 1, borderColor: COLORS.success, justifyContent: 'center', alignItems: 'center' },
  slotReadyText: { color: COLORS.success, fontSize: 13, fontFamily: 'LilitaOne_400Regular' },

  // ── Room code display ──
  roomNameBadge: { color: COLORS.primary, fontFamily: 'Inter_700Bold', fontSize: 16, marginBottom: 6 },
  roomCode: { fontSize: 38, fontFamily: 'LilitaOne_400Regular', color: COLORS.gold, letterSpacing: 5, marginBottom: 12 },
  copyBtn: { backgroundColor: COLORS.surfaceAlt, paddingVertical: 8, paddingHorizontal: 20, borderRadius: 10, marginBottom: 6, borderWidth: 1, borderColor: COLORS.gold },
  copyBtnText: { color: COLORS.gold, fontFamily: 'Inter_700Bold', fontSize: 13 },

  // ── Pending join requests ──
  pendingBlock: { width: '100%', backgroundColor: 'rgba(245,200,66,0.08)', borderRadius: 14, padding: 14, marginTop: 14, borderWidth: 1, borderColor: 'rgba(245,200,66,0.25)' },
  pendingTitle: { color: COLORS.gold, fontFamily: 'Inter_700Bold', fontSize: 13, marginBottom: 10 },
  pendingRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  pendingAvatar: { fontSize: 22, marginRight: 8 },
  pendingAvatarImage: { width: 28, height: 28, resizeMode: 'contain', marginRight: 8 },
  pendingName: { flex: 1, color: COLORS.text, fontFamily: 'Inter_400Regular', fontSize: 14 },
  approveBtn: { backgroundColor: COLORS.success, borderRadius: 8, width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginRight: 6 },
  approveBtnText: { color: COLORS.white, fontFamily: 'Inter_700Bold', fontSize: 16 },
  rejectBtn: { backgroundColor: COLORS.danger, borderRadius: 8, width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  rejectBtnText: { color: COLORS.white, fontFamily: 'Inter_700Bold', fontSize: 16 },

  // ── Misc ──
  waitText: { color: COLORS.textSecondary, fontFamily: 'Inter_400Regular', fontSize: 15, textAlign: 'center', marginBottom: 8 },
  saveHint: { color: '#DDBFA1', fontFamily: 'Inter_400Regular', fontSize: 12, textAlign: 'center', marginTop: 8 },
  helpBtn: { minHeight: 44, paddingHorizontal: 16, marginTop: 4, justifyContent: 'center' },
  helpBtnText: { color: '#DDBFA1', fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  resumeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    marginBottom: 20,
    borderRadius: BORDER_RADIUS.lg,
    backgroundColor: COLORS.primary,
  },
  resumeTitle: { color: COLORS.white, fontFamily: 'LilitaOne_400Regular', fontSize: 16 },
  resumeMeta: { color: 'rgba(255,255,255,0.85)', fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 4 },
  resumeIcon: { color: COLORS.white, fontSize: 20, marginLeft: 12 },
  hintText: { color: COLORS.textMuted, fontFamily: 'Inter_400Regular', fontSize: 12, textAlign: 'center', marginBottom: 8 },
  errorText: { color: COLORS.danger, fontFamily: 'Inter_700Bold', fontSize: 14, textAlign: 'center', paddingHorizontal: 20, marginBottom: 10 },
  backBtn: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 44 : 20,
    left: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.06)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    zIndex: 100,
  },
  backBtnText: {
    color: COLORS.white,
    fontSize: 22,
    fontFamily: 'Inter_700Bold',
    marginTop: Platform.OS === 'ios' ? -2 : 0,
  },
  deleteRoomBtn: {
    width: '100%',
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(239,68,68,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.3)',
    alignItems: 'center',
    marginTop: 16,
  },
  deleteRoomBtnText: {
    color: COLORS.danger,
    fontFamily: 'LilitaOne_400Regular',
    fontSize: 13,
    letterSpacing: 1.5,
  },

  // ── Legacy (used in startSolo / stepper stubs) ──
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 20, marginBottom: 6 },
  stepperButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.primary, justifyContent: 'center', alignItems: 'center' },
  stepperButtonDisabled: { opacity: 0.3 },
  stepperButtonActive: { borderColor: COLORS.primary },
  stepperButtonText: { color: COLORS.white, fontSize: 22, fontFamily: 'LilitaOne_400Regular' },
  stepperValue: { color: COLORS.text, fontSize: 32, fontFamily: 'LilitaOne_400Regular', minWidth: 40, textAlign: 'center' },
  stepperInfo: { color: COLORS.textMuted, fontFamily: 'Inter_400Regular', fontSize: 13, marginBottom: 16 },
  stepperLabel: { color: COLORS.text, fontFamily: 'Inter_700Bold', fontSize: 14, marginBottom: 8 },
  winConditionRow: { flexDirection: 'row', gap: 8, marginBottom: 8, width: '100%' },
  winConditionChip: { flex: 1, borderRadius: 10, borderWidth: 1.5, borderColor: COLORS.surfaceBorder, paddingVertical: 8, alignItems: 'center' },
  winConditionChipActive: { borderColor: COLORS.primary },
  winConditionChipText: { color: COLORS.textSecondary, fontFamily: 'Inter_700Bold', fontSize: 12 },
  winConditionChipTextActive: { color: COLORS.primary },
  winConditionSub: { width: '100%', marginBottom: 8 },
  identityRow: { flexDirection: 'row', marginBottom: 10, width: '100%' },
  avatarList: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginBottom: 10 },
  avatarBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.surface, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: 'transparent' },
  avatarBtnActive: { borderColor: COLORS.primary },
  avatarEmoji: { fontSize: 24 },
  divider: { height: 1, backgroundColor: COLORS.surfaceBorder, width: '100%', marginVertical: 20 },
  buttonTextOnly: { marginTop: 10, padding: 10 },
  linkText: { color: COLORS.textMuted, fontFamily: 'Inter_400Regular', fontSize: 15, textDecorationLine: 'underline' },
  button: { backgroundColor: COLORS.primary, paddingVertical: 14, paddingHorizontal: 24, borderRadius: 14, width: '100%', alignItems: 'center', marginVertical: 8 },
  buttonSecondary: { backgroundColor: COLORS.primaryDark },
  buttonText: { color: COLORS.white, fontFamily: 'Inter_700Bold', fontSize: 16 },
  buttonOnline: { backgroundColor: COLORS.primary },
  buttonOnlineSecondary: { backgroundColor: COLORS.primaryDark },
  input: { backgroundColor: COLORS.surface, width: '100%', padding: 14, borderRadius: 12, fontSize: 16, fontFamily: 'Inter_400Regular', marginBottom: 10, textAlign: 'center', color: COLORS.text, borderWidth: 1, borderColor: COLORS.surfaceBorder },
  sectionTitle: { fontSize: 14, fontFamily: 'Inter_700Bold', color: COLORS.textSecondary, marginBottom: 10, alignSelf: 'flex-start' },
  centeredContent: { flex: 1, justifyContent: 'center', alignItems: 'center', width: '100%' },
  title: { fontSize: 38, fontFamily: 'LilitaOne_400Regular', color: COLORS.madaRed, marginBottom: 24 },
  roomNameDisplay: { color: COLORS.primary, fontFamily: 'Inter_700Bold', fontSize: 16, marginBottom: 6 },
  roomCodeText: { fontSize: 38, fontFamily: 'LilitaOne_400Regular', color: COLORS.gold, letterSpacing: 4, marginVertical: 12 },
  copyButton: { backgroundColor: COLORS.surfaceAlt, paddingVertical: 8, paddingHorizontal: 20, borderRadius: 10, marginBottom: 8, borderWidth: 1, borderColor: COLORS.gold },
  copyButtonText: { color: COLORS.gold, fontFamily: 'Inter_700Bold', fontSize: 13 },
  liveRoomsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', marginBottom: 4 },
  refreshButton: { padding: 6 },
  refreshButtonText: { color: COLORS.primary, fontSize: 22, fontFamily: 'Inter_700Bold' },
  liveRoomRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', backgroundColor: COLORS.surface, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8, borderWidth: 1, borderColor: COLORS.surfaceBorder },
  liveRoomCode: { color: COLORS.text, fontFamily: 'Inter_700Bold', fontSize: 15, letterSpacing: 1 },
  liveRoomMeta: { color: COLORS.textMuted, fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 2 },
  statusBadge: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  statusBadgeLobby: { backgroundColor: 'rgba(34,197,94,0.2)' },
  statusBadgePlaying: { backgroundColor: 'rgba(239,68,68,0.2)' },
  statusBadgeText: { color: COLORS.text, fontFamily: 'Inter_400Regular', fontSize: 11 },
  joinLiveButton: { backgroundColor: COLORS.success, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
  joinLiveButtonText: { color: COLORS.white, fontFamily: 'Inter_700Bold', fontSize: 12 },
  watchButton: { backgroundColor: COLORS.surfaceAlt, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: COLORS.surfaceBorder },
  watchButtonText: { color: COLORS.textSecondary, fontFamily: 'Inter_700Bold', fontSize: 12 },
  pendingSection: { width: '100%', backgroundColor: 'rgba(245,200,66,0.08)', borderRadius: 12, padding: 12, marginTop: 16, borderWidth: 1, borderColor: 'rgba(245,200,66,0.25)' },
  pendingSectionTitle: { color: COLORS.gold, fontFamily: 'Inter_700Bold', fontSize: 13, marginBottom: 8 },
  approveButton: { backgroundColor: COLORS.success, borderRadius: 8, width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginRight: 6 },
  approveButtonText: { color: COLORS.white, fontFamily: 'Inter_700Bold', fontSize: 16 },
  rejectButton: { backgroundColor: COLORS.danger, borderRadius: 8, width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  rejectButtonText: { color: COLORS.white, fontFamily: 'Inter_700Bold', fontSize: 16 },
  connectingHint: { color: COLORS.textMuted, fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 6, textAlign: 'center' },
  waitingSlot: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.backgroundAlt, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: COLORS.surfaceBorder, borderStyle: 'dashed' },
  waitingSlotText: { color: COLORS.textMuted, fontFamily: 'Inter_400Regular', fontSize: 14 },
  playerCardItem: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface, borderRadius: 12, padding: 12, gap: 12, borderWidth: 1, borderColor: COLORS.surfaceBorder },
  playerCardAvatar: { fontSize: 26 },
  playerCardInfo: { flex: 1 },
  playerCardName: { color: COLORS.text, fontFamily: 'Inter_700Bold', fontSize: 15 },
  playerCardRole: { color: COLORS.textMuted, fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 1 },
  playerCardReady: { width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(34,197,94,0.15)', borderWidth: 1, borderColor: COLORS.success, justifyContent: 'center', alignItems: 'center' },
  playerCardReadyText: { color: COLORS.success, fontSize: 13, fontFamily: 'LilitaOne_400Regular' },
});
