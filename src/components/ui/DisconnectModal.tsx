import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useGameStore } from '../../store/useGameStore';
import { NetworkManager } from '../../network/NetworkManager';
import { handleGamePacket } from '../../network/gameMessages';
import { RELAY_URL } from '../../constants/config';
import { COLORS, FONTS } from '../../styles/theme';
import { Button, Sheet } from './kit';

/**
 * DisconnectModal — Full-screen blocking overlay shown when network
 * connection to the host is lost during gameplay.
 *
 * - networkStatus === 'disconnected'      → client lost connection (no choice)
 * - networkStatus === 'host_disconnected' → host left (offer: continue with bot OR quit)
 */
export const DisconnectModal = () => {
  const networkStatus = useGameStore((s) => s.networkStatus);
  const networkRole = useGameStore((s) => s.networkRole);
  const resetToLobby = useGameStore((s) => s.resetToLobby);
  const convertHostToBot = useGameStore((s) => s.convertHostToBot);
  const localPlayerId = useGameStore((s) => s.localPlayerId);
  const localPlayerName = useGameStore((s) => s.localPlayerName);
  const localPlayerAvatar = useGameStore((s) => s.localPlayerAvatar);

  const [countdown, setCountdown] = useState(60);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [reconnectError, setReconnectError] = useState<string | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const isVisible =
    (networkStatus === 'disconnected' || networkStatus === 'host_disconnected') &&
    networkRole !== 'local';

  const isHostGone = networkStatus === 'host_disconnected';
  // Can reconnect if we are a client and have a room code stored
  const storedRoomCode = NetworkManager.getRoomCode();
  const canReconnect = networkRole === 'client' && !!storedRoomCode && !!localPlayerId && !isHostGone;

  // Start countdown when modal becomes visible
  useEffect(() => {
    if (!isVisible) {
      setCountdown(60);
      setReconnectError(null);
      if (countdownRef.current) clearInterval(countdownRef.current);
      return;
    }
    setCountdown(60);
    countdownRef.current = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) {
          clearInterval(countdownRef.current!);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => { if (countdownRef.current) clearInterval(countdownRef.current); };
  }, [isVisible]);

  const handleReconnect = async () => {
    if (!storedRoomCode || !localPlayerId) return;
    setIsReconnecting(true);
    setReconnectError(null);
    try {
      NetworkManager.setTransport('websocket', RELAY_URL);
      await NetworkManager.rejoinRoom(storedRoomCode, localPlayerId, localPlayerName, localPlayerAvatar);
      NetworkManager.onMessage(handleGamePacket);
      setIsReconnecting(false);
    } catch (e: any) {
      setReconnectError(e.message || 'Reconnexion échouée');
      setIsReconnecting(false);
    }
  };

  if (!isVisible) return null;

  if (isHostGone) {
    return (
      <Sheet
        title="L'hôte a quitté"
        width={380}
        footer={<><Button style={styles.fill} label="Quitter" onPress={resetToLobby} /><Button style={styles.fill} kind="primary" label="Continuer" onPress={convertHostToBot} /></>}
      >
        <Text style={styles.text}>Vous pouvez continuer la partie : un bot prendra sa place.</Text>
      </Sheet>
    );
  }

  const canRetry = canReconnect && countdown > 0;
  return (
    <Sheet
      title="Connexion perdue"
      width={380}
      footer={
        <>
          <Button style={styles.fill} label="Accueil" onPress={resetToLobby} />
          {canRetry && <Button style={styles.fill} kind="primary" label={isReconnecting ? 'Connexion…' : 'Reconnecter'} disabled={isReconnecting} onPress={handleReconnect} />}
        </>
      }
    >
      <Text style={styles.text}>
        {canRetry ? `L'hôte ne répond plus. Vous pouvez vous reconnecter pendant ${countdown} s.` : "L'hôte ne répond plus. La partie ne peut pas continuer."}
      </Text>
      {reconnectError && <Text style={[styles.text, styles.error]}>{reconnectError}</Text>}
    </Sheet>
  );
};

const styles = StyleSheet.create({
  text: { color: COLORS.ink, fontSize: 19, lineHeight: 25, fontFamily: FONTS.regular },
  error: { color: COLORS.red, marginTop: 8 },
  fill: { flex: 1 },
});
