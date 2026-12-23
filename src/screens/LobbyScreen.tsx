import { Icon } from '../components/ui/Icon';
import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, TextInput, SafeAreaView, ActivityIndicator, Clipboard, ScrollView, Platform, Image, LayoutAnimation } from 'react-native';
import { COLORS, FONTS, LIFT, RADIUS } from '../styles/theme';
import { NetworkManager } from '../network/NetworkManager';
import { handleHostRequest } from '../network/gameMessages';
import { useGameStore, getNetworkSnapshot } from '../store/useGameStore';
import { RELAY_URL, RELAY_HTTP_URL } from '../constants/config';
import { saveSession, loadSession, clearSession, loadGameState, clearGameState, saveHostSecret, getHostSecret, removeHostSecret } from '../utils/sessionStorage';
import { readJson, writeJson } from '../utils/kv';
import { loadSoloSave, resumeSoloGame, SOLO_PLAYER_ID, SoloSave } from '../utils/soloSave';
import { Button } from '../components/ui/kit';
import { TILE_ART } from '../constants/tileArt';
import { useGameLayout } from '../hooks/useGameLayout';
import { HowToPlay } from '../components/ui/HowToPlay';
import { computeNetWorth } from '../engine/rules';
import { formatCurrency } from '../utils/mathHelpers';
import { getRandomBotNames } from '../utils/botNames';
import { TOKENS, TOKEN_IMAGES, pickBotTokens } from '../constants/tokens';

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

/** Couvercle de la boîte : le logo du jeu dans le cadre du lamba. */
const BoxCover = ({ size }: { size: number }) => (
  <View style={[styles.cover, { width: size, height: size }]}>
    <Image source={require('../../assets/images/table/frame.webp')} style={styles.coverFrame} />
    <View style={[styles.coverArt, { margin: size * 0.077 }]}>
      <Image source={require('../../assets/images/central-board-mada.webp')} style={styles.coverLogo} resizeMode="contain" />
    </View>
  </View>
);

/** Carte d'un mode de jeu : une illustration, un titre et ses réglages une fois ouverte. */
const ModeCard = ({ art, title, detail, open, onToggle, children }: {
  art: string; title: string; detail: string; open: boolean; onToggle: () => void; children: React.ReactNode;
}) => (
  <View style={styles.modeCard}>
    <TouchableOpacity style={styles.modeHeader} onPress={onToggle} activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ expanded: open }}>
      <Image source={TILE_ART[art]} style={styles.modeArt} resizeMode="cover" />
      <View style={{ flex: 1 }}>
        <Text style={styles.modeTitle}>{title}</Text>
        <Text style={styles.modeDesc}>{detail}</Text>
      </View>
      <Icon name={open ? 'chevron-up' : 'chevron-down'} size={26} color={COLORS.ink} />
    </TouchableOpacity>
    {open && <View style={styles.modeBody}>{children}</View>}
  </View>
);

export const LobbyScreen = () => {
  const { isWide } = useGameLayout();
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
              {t === 'last_standing' ? 'Dernier en jeu' : t === 'fortune_limit' ? 'Fortune' : 'Chrono'}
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
      <Image source={require('../../assets/images/table/cloth.webp')} style={styles.cloth} resizeMode="repeat" />
      <HowToPlay visible={help !== 'none'} onClose={closeHelp} doneLabel={help === 'first' ? 'Jouer' : 'Compris'} />
      {mode !== 'select' && (
        <TouchableOpacity style={styles.backBtn} accessibilityLabel="Retour" onPress={handleBackPress} activeOpacity={0.7}>
          <Icon name="arrow-left" size={24} color={COLORS.ink} />
        </TouchableOpacity>
      )}

      {/* ════════════════════════ SELECT ════════════════════════ */}
      {mode === 'select' && (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

          <View style={[styles.home, isWide && styles.homeWide]}>
          <View style={[styles.box, isWide && styles.boxWide]}>
            <BoxCover size={isWide ? 440 : 250} />
            <Text style={styles.edition}>Ariary Luxe Edition</Text>
            <Button label="Comment jouer" onPress={() => setHelp('menu')} style={styles.help} />
          </View>
          <View style={[styles.column, isWide && styles.columnWide]}>

          {connectionError ? <Text style={styles.errorText}>{connectionError}</Text> : null}

          <View style={styles.content}>

            {/* ── PARTIE SAUVEGARDÉE ── */}
            {soloSave && (
              <TouchableOpacity style={styles.resumeCard} onPress={() => resumeSoloGame(soloSave)} activeOpacity={0.8}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.resumeTitle}>Reprendre la partie solo</Text>
                  <Text style={styles.resumeMeta}>{describeSave(soloSave)}</Text>
                </View>
                <Icon name="play" size={28} color={COLORS.onColor} />
              </TouchableOpacity>
            )}

            {/* ── IDENTITÉ ── */}
            <View style={[styles.section, styles.paper]}>
              <Text style={styles.sectionLabel}>Votre nom</Text>
              <View style={styles.inputContainer}>
                <TextInput
                  style={styles.nameInput}
                  value={localPlayerName}
                  onChangeText={(t) => setLocalPlayerInfo(t, localPlayerAvatar)}
                  placeholder="Votre pseudo"
                  placeholderTextColor={COLORS.inkSoft}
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
              <View style={styles.modeCards}>

                {/* SOLO */}
                <ModeCard art="27" title="Solo" detail="Contre les bots" open={expandedMode === 'solo'} onToggle={() => toggleMode('solo')}>
                      <WinOptions />
                      <BotStepper min={1} max={7} />
                      <Button kind="primary" label={soloSave ? 'Nouvelle partie' : 'Jouer'} onPress={handleStartSolo} />
                      {soloSave && <Text style={styles.saveHint}>Remplace la partie sauvegardée</Text>}
                    </ModeCard>

                {/* LAN — mobile only */}
                {Platform.OS !== 'web' && (
                  <ModeCard art="18" title="Wi-Fi local" detail="Sur le même réseau" open={expandedMode === 'lan'} onToggle={() => toggleMode('lan')}>
                        <Button kind="primary" label="Héberger" onPress={handleHost} />
                        <View style={styles.separator} />
                        <TextInput
                          style={styles.codeInput}
                          placeholder="192.168.1.15"
                          placeholderTextColor={COLORS.inkSoft}
                          value={clientInputIp}
                          onChangeText={setClientInputIp}
                          keyboardType="numbers-and-punctuation"
                          autoCapitalize="none"
                          autoCorrect={false}
                        />
                        <Button label={isConnecting ? 'Connexion…' : 'Rejoindre'} disabled={isConnecting} onPress={handleJoin} />
                      </ModeCard>
                )}

                {/* EN LIGNE */}
                <ModeCard art="5" title="En ligne" detail="Partout dans le monde" open={expandedMode === 'online'} onToggle={() => toggleMode('online')}>
                      <TextInput
                        style={styles.codeInput}
                        placeholder="Nom de la partie (facultatif)"
                        placeholderTextColor={COLORS.inkSoft}
                        value={onlineRoomName}
                        onChangeText={setOnlineRoomName}
                        maxLength={32}
                        autoCorrect={false}
                      />
                      <WinOptions />
                      <Button kind="primary" label={isConnecting ? 'Connexion…' : 'Créer une partie'} disabled={isConnecting} onPress={handleOnlineHost} />
                      {isConnecting && <Text style={styles.hintText}>Connexion au serveur… (~30s la 1ère fois)</Text>}
                      <View style={styles.separator} />
                      <TextInput
                        style={styles.codeInput}
                        placeholder="Code (ex: TANA-4892)"
                        placeholderTextColor={COLORS.inkSoft}
                        value={clientInputRoomCode}
                        onChangeText={setClientInputRoomCode}
                        autoCapitalize="characters"
                        autoCorrect={false}
                      />
                      <Button label={isConnecting ? 'Connexion…' : 'Rejoindre'} disabled={isConnecting} onPress={handleOnlineJoin} />
                    </ModeCard>

              </View>
            </View>

            {/* ── PARTIES EN COURS ── */}
            <View style={styles.section}>
              <View style={styles.liveHeader}>
                <Text style={[styles.sectionLabel, styles.onCloth]}>Parties en cours</Text>
                <TouchableOpacity onPress={fetchLiveRooms} disabled={isFetchingRooms} style={styles.refreshBtn} accessibilityLabel="Actualiser">
                  {isFetchingRooms
                    ? <ActivityIndicator size="small" color={COLORS.ink} />
                    : <Icon name="refresh" size={24} color={COLORS.clothText} />}
                </TouchableOpacity>
              </View>
              {liveRooms.length === 0 ? (
                <Text style={[styles.hintText, styles.onCloth]}>Aucune partie en cours</Text>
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
                      <TouchableOpacity style={styles.joinBtn} disabled={isConnecting} onPress={() => savedSession!.localPlayerId === 'host' ? handleHostRejoin(savedSession!) : handleRejoin(savedSession!)}>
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
          </View>
          </View>
        </ScrollView>
      )}

      {/* ════════════════════════ HOST (LAN) ════════════════════════ */}
      {mode === 'host' && (
        <ScrollView contentContainerStyle={styles.pageScrollCenter} showsVerticalScrollIndicator={false}>
          <BoxCover size={180} />
          <View style={[styles.content, styles.paper, styles.room]}>
            <Text style={[styles.pageTitle, { marginTop: 10 }]}>Héberger en Wi-Fi</Text>
            <Text style={styles.ipText}>{hostIp || '…'}</Text>
            <Text style={styles.hintText}>Partagez cette IP avec vos amis</Text>
            <View style={styles.playerCardsList}>
              <PlayerSlot avatar={localPlayerAvatar} name={localPlayerName} role="Hôte" isReady={true} />
              {connectedClients.length === 0
                ? <PlayerSlot waiting />
                : connectedClients.map((c, i) => <PlayerSlot key={c.socketId} avatar={c.avatar} name={c.name || `Joueur ${i+2}`} role="Client" isReady={c.isReady} />)}
            </View>
            <BotStepper min={Math.max(0, 1 - connectedClients.length)} max={8 - 1 - connectedClients.length} />
            <Button
              kind="primary"
              style={styles.launch}
              label={connectedClients.length === 0 ? 'Lancer avec des bots' : connectedClients.every(c => c.isReady) ? 'Lancer la partie' : 'En attente des joueurs'}
              disabled={connectedClients.length > 0 && !connectedClients.every(c => c.isReady)}
              onPress={startGame}
            />
          </View>
        </ScrollView>
      )}

      {/* ════════════════════════ CLIENT (LAN) ════════════════════════ */}
      {mode === 'client' && (
        <ScrollView contentContainerStyle={styles.pageScrollCenter} showsVerticalScrollIndicator={false}>
          <BoxCover size={180} />
          <View style={[styles.content, styles.paper, styles.room]}>
            <Text style={[styles.pageTitle, { marginTop: 10 }]}>Connecté à {clientInputIp}</Text>
            <PlayerSlot avatar={localPlayerAvatar} name={localPlayerName} role="Connecté" isReady={isLocalReady} />
            
            {!isLocalReady ? (
              <Button
                kind="primary"
                style={styles.launch}
                label="Je suis prêt"
                onPress={() => {
                  setIsLocalReady(true);
                  NetworkManager.sendMessage({ type: 'PLAYER_READY', payload: { isReady: true } });
                }}
              />
            ) : (
              <>
                <ActivityIndicator size="large" color={COLORS.green} style={{ marginVertical: 30 }} />
                <Text style={styles.waitText}>En attente de l'hôte…</Text>
              </>
            )}
          </View>
        </ScrollView>
      )}

      {/* ════════════════════════ ONLINE HOST ════════════════════════ */}
      {mode === 'online_host' && (
        <ScrollView contentContainerStyle={styles.pageScrollCenter} showsVerticalScrollIndicator={false}>
          <BoxCover size={180} />
          <View style={[styles.content, styles.paper, styles.room]}>
            {onlineRoomName.trim() ? <Text style={styles.roomNameBadge}>"{onlineRoomName.trim()}"</Text> : null}
            <Text style={styles.sectionLabel}>Code de la partie</Text>
            <Text style={styles.roomCode}>{roomCode}</Text>
            <Button label={roomCodeCopied ? 'Copié' : 'Copier le code'} onPress={handleCopyRoomCode} />
            <Text style={styles.hintText}>Partagez ce code avec vos amis</Text>

            <Text style={[styles.sectionLabel, { marginTop: 20 }]}>Joueurs</Text>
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

            <Button
              kind="primary"
              style={styles.launch}
              label={connectedClients.length === 0 ? 'Lancer avec des bots' : connectedClients.every(c => c.isReady) ? 'Lancer la partie' : 'En attente des joueurs'}
              disabled={connectedClients.length > 0 && !connectedClients.every(c => c.isReady)}
              onPress={startGame}
            />
            <Button label="Supprimer la partie" style={styles.deleteRoom} onPress={handleDeleteRoom} />
          </View>
        </ScrollView>
      )}

      {/* ════════════════════════ ONLINE CLIENT ════════════════════════ */}
      {mode === 'online_client' && (
        <ScrollView contentContainerStyle={styles.pageScrollCenter} showsVerticalScrollIndicator={false}>
          <BoxCover size={180} />
          <View style={[styles.content, styles.paper, styles.room]}>
            <Text style={[styles.pageTitle, { marginTop: 10 }]}>Partie {clientInputRoomCode.toUpperCase()}</Text>
            <PlayerSlot avatar={localPlayerAvatar} name={localPlayerName} role="Connecté" isReady={isLocalReady} />
            
            {!isLocalReady ? (
              <Button
                kind="primary"
                style={styles.launch}
                label="Je suis prêt"
                onPress={() => {
                  setIsLocalReady(true);
                  NetworkManager.sendMessage({ type: 'PLAYER_READY', payload: { isReady: true } });
                }}
              />
            ) : (
              <>
                <ActivityIndicator size="large" color={COLORS.green} style={{ marginVertical: 30 }} />
                <Text style={styles.waitText}>En attente de l'hôte…</Text>
              </>
            )}
          </View>
        </ScrollView>
      )}

    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.cloth },
  cloth: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  scrollContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 28 },
  pageScrollCenter: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 18, paddingVertical: 40 },
  onCloth: { color: COLORS.clothText },

  // ── Accueil ──
  home: { width: '100%', alignItems: 'center' },
  homeWide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 64 },
  box: { alignItems: 'center', gap: 10, marginBottom: 20 },
  boxWide: { marginBottom: 0 },
  column: { width: '100%', alignItems: 'center' },
  columnWide: { width: 440 },
  content: { width: '92%', maxWidth: 440 },
  cover: { ...LIFT, backgroundColor: COLORS.cloth },
  coverFrame: { position: 'absolute', width: '100%', height: '100%' },
  coverArt: { flex: 1, backgroundColor: COLORS.paper },
  coverLogo: { width: '100%', height: '100%' },
  edition: { color: COLORS.clothText, fontSize: 20, fontFamily: FONTS.regular },
  help: { minWidth: 160 },

  // ── Papier ──
  paper: { padding: 16, borderRadius: RADIUS, backgroundColor: COLORS.paper, ...LIFT },
  section: { width: '100%', marginBottom: 14 },
  sectionLabel: { color: COLORS.ink, fontSize: 18, fontFamily: FONTS.bold, marginBottom: 6 },
  inputContainer: { marginBottom: 14 },
  nameInput: {
    width: '100%', height: 48, paddingHorizontal: 12, borderRadius: RADIUS, borderWidth: 1.5, borderColor: COLORS.ink,
    color: COLORS.ink, fontSize: 22, fontFamily: FONTS.bold,
  },
  tokenScrollContainer: { gap: 6, paddingBottom: 6 },
  tokenBtn: { width: 70, alignItems: 'center', paddingVertical: 6, borderRadius: RADIUS, borderWidth: 2, borderColor: 'transparent' },
  tokenBtnActive: { borderColor: COLORS.ink, backgroundColor: COLORS.yellow },
  tokenImage: { width: 44, height: 44, resizeMode: 'contain' },
  tokenLabel: { color: COLORS.ink, fontSize: 15, fontFamily: FONTS.regular, textAlign: 'center' },
  tokenLabelActive: { fontFamily: FONTS.bold },

  // ── Modes ──
  modeCards: { gap: 10 },
  modeCard: { borderRadius: RADIUS, overflow: 'hidden', backgroundColor: COLORS.paper, ...LIFT },
  modeHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingRight: 14 },
  modeArt: { width: 132, height: 80 },
  modeTitle: { color: COLORS.ink, fontSize: 26, lineHeight: 29, fontFamily: FONTS.bold },
  modeDesc: { color: COLORS.inkSoft, fontSize: 17, fontFamily: FONTS.regular },
  modeBody: { padding: 16 },

  winBlock: { marginBottom: 10 },
  chipRow: { flexDirection: 'row', marginBottom: 8 },
  chip: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginRight: -1.5, borderWidth: 1.5, borderColor: COLORS.ink },
  chipActive: { backgroundColor: COLORS.ink },
  chipText: { color: COLORS.ink, fontSize: 17, fontFamily: FONTS.regular },
  chipTextActive: { color: COLORS.onColor, fontFamily: FONTS.bold },

  botRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  stepperInline: { flexDirection: 'row', alignItems: 'center' },
  stepBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: COLORS.ink },
  stepBtnDisabled: { opacity: 0.3 },
  stepBtnText: { color: COLORS.ink, fontSize: 24, lineHeight: 28, fontFamily: FONTS.bold },
  stepVal: { width: 44, color: COLORS.ink, fontSize: 24, fontFamily: FONTS.bold, textAlign: 'center' },
  stepHint: { color: COLORS.inkSoft, fontSize: 17, fontFamily: FONTS.regular },

  separator: { height: 1, marginVertical: 14, backgroundColor: COLORS.line },
  codeInput: {
    width: '100%', height: 48, paddingHorizontal: 12, marginBottom: 10, borderRadius: RADIUS, borderWidth: 1.5, borderColor: COLORS.ink,
    color: COLORS.ink, fontSize: 19, fontFamily: FONTS.bold,
  },

  // ── Partie sauvegardée ──
  resumeCard: { flexDirection: 'row', alignItems: 'center', padding: 14, marginBottom: 14, borderRadius: RADIUS, backgroundColor: COLORS.green, ...LIFT },
  resumeTitle: { color: COLORS.onColor, fontSize: 23, fontFamily: FONTS.bold },
  resumeMeta: { color: COLORS.onColor, fontSize: 16, fontFamily: FONTS.regular },
  saveHint: { color: COLORS.inkSoft, fontSize: 16, fontFamily: FONTS.regular, textAlign: 'center', marginTop: 8 },

  // ── Parties en cours ──
  liveHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  refreshBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  liveRow: { padding: 14, marginBottom: 10, borderRadius: RADIUS, backgroundColor: COLORS.paper, ...LIFT },
  liveRowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 },
  liveRoomName: { color: COLORS.ink, fontSize: 21, fontFamily: FONTS.bold },
  liveCode: { color: COLORS.ink, fontSize: 18, fontFamily: FONTS.bold },
  liveMeta: { color: COLORS.inkSoft, fontSize: 17, fontFamily: FONTS.regular },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 3 },
  badgeLobby: { backgroundColor: COLORS.green },
  badgePlaying: { backgroundColor: COLORS.ink },
  badgeText: { color: COLORS.onColor, fontSize: 15, fontFamily: FONTS.regular },
  liveRowActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  joinBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: RADIUS, backgroundColor: COLORS.green },
  joinBtnText: { color: COLORS.onColor, fontSize: 18, fontFamily: FONTS.bold },
  watchBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: RADIUS, borderWidth: 1.5, borderColor: COLORS.ink },
  watchBtnText: { color: COLORS.ink, fontSize: 18, fontFamily: FONTS.bold },
  deleteBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  deleteBtnText: { color: COLORS.red, fontSize: 24 },

  // ── Salle d'attente ──
  room: { alignItems: 'stretch' },
  pageTitle: { color: COLORS.ink, fontSize: 25, fontFamily: FONTS.bold, marginBottom: 12 },
  ipText: { color: COLORS.ink, fontSize: 38, fontFamily: FONTS.bold, textAlign: 'center' },
  roomNameBadge: { color: COLORS.ink, fontSize: 25, fontFamily: FONTS.bold, marginBottom: 6 },
  roomCode: { color: COLORS.ink, fontSize: 48, lineHeight: 54, letterSpacing: 2, fontFamily: FONTS.bold, marginBottom: 8 },
  playerCardsList: { marginBottom: 14 },
  playerSlot: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  playerSlotWaiting: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, opacity: 0.6 },
  slotAvatar: { width: 42, fontSize: 28, textAlign: 'center' },
  slotAvatarImage: { width: 42, height: 42, resizeMode: 'contain' },
  slotName: { color: COLORS.ink, fontSize: 21, fontFamily: FONTS.bold },
  slotRole: { color: COLORS.inkSoft, fontSize: 16, fontFamily: FONTS.regular },
  slotReady: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.green },
  slotReadyText: { color: COLORS.onColor, fontSize: 18 },
  launch: { marginTop: 10 },
  deleteRoom: { marginTop: 8 },

  pendingBlock: { padding: 12, marginBottom: 8, borderRadius: RADIUS, backgroundColor: COLORS.yellow },
  pendingTitle: { color: COLORS.ink, fontSize: 18, fontFamily: FONTS.bold, marginBottom: 6 },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pendingAvatar: { fontSize: 26 },
  pendingAvatarImage: { width: 36, height: 36, resizeMode: 'contain' },
  pendingName: { flex: 1, color: COLORS.ink, fontSize: 20, fontFamily: FONTS.bold },
  approveBtn: { width: 44, height: 44, borderRadius: RADIUS, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.green },
  approveBtnText: { color: COLORS.onColor, fontSize: 22 },
  rejectBtn: { width: 44, height: 44, borderRadius: RADIUS, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.paper },
  rejectBtnText: { color: COLORS.ink, fontSize: 22 },

  waitText: { color: COLORS.ink, fontSize: 19, fontFamily: FONTS.regular, textAlign: 'center' },
  hintText: { color: COLORS.inkSoft, fontSize: 17, fontFamily: FONTS.regular, textAlign: 'center', marginVertical: 6 },
  errorText: {
    width: '92%', maxWidth: 440, padding: 10, marginBottom: 12, borderRadius: RADIUS, overflow: 'hidden',
    color: COLORS.onColor, backgroundColor: COLORS.ink, fontSize: 18, fontFamily: FONTS.bold, textAlign: 'center',
  },
  backBtn: {
    position: 'absolute', zIndex: 100, top: Platform.OS === 'ios' ? 48 : 16, left: 16, width: 48, height: 48,
    alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS, backgroundColor: COLORS.paper, ...LIFT,
  },
});
