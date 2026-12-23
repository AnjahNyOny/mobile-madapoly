import React, { useEffect, useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { TURN_TIMEOUT_MS, useGameStore } from '../../store/useGameStore';
import { COLORS, FONTS, LIFT, RADIUS } from '../../styles/theme';
import { useGameLayout } from '../../hooks/useGameLayout';
import { Icon } from './Icon';
import { Button, TokenDisc } from './kit';
import { DeedFan, DeedPiles } from './DeedHand';
import { playerColor } from '../../constants/players';
import { Player } from '../../types';
import { PlayerCard } from './PlayerCard';
import { DiceDisplay } from './DiceDisplay';
import { PropertyModal } from './PropertyModal';
import { EventToast } from './EventToast';
import { DisconnectModal } from './DisconnectModal';
import { JailPanel } from './JailPanel';
import { DebtPanel } from './DebtPanel';
import { AuctionPanel } from './AuctionPanel';
import { Confetti } from './Confetti';
import { SettingsButton } from './ForfeitButton';
import { GameLogPanel } from './GameLogPanel';
import { PlayerPropertiesModal } from './PlayerPropertiesModal';
import { PropertyDetailModal } from './PropertyDetailModal';
import { CardModal } from './CardModal';
import { TradeModal } from './TradeModal';
import { NetworkManager } from '../../network/NetworkManager';
import { buildableIds, computeNetWorth } from '../../engine/rules';
import { formatCurrency } from '../../utils/mathHelpers';

/** Languette de papier au bord de l'écran. */
const Tab = ({ icon, label, onPress, wide }: { icon: string; label: string; onPress: () => void; wide: boolean }) => (
  <TouchableOpacity
    style={[styles.tab, wide && styles.tabWide]}
    onPress={onPress}
    activeOpacity={0.75}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    <Icon name={icon} size={21} color={COLORS.ink} />
    <Text style={styles.tabLabel} numberOfLines={1}>{label}</Text>
  </TouchableOpacity>
);

/**
 * HUDLayer — pièces de jeu posées sur la table, sans barre ni panneau.
 *   Téléphone : adversaires en haut ; en bas, le joueur, sa main et les dés.
 *   Ordinateur : joueurs à gauche, titres étalés et dés à droite, plateau entier au centre.
 */
export const HUDLayer = ({ isOverview, onToggleOverview }: { isOverview: boolean; onToggleOverview: () => void }) => {
  const { isWide, width, hud, topInset, bottomInset } = useGameLayout();
  const players = useGameStore((s) => s.players);
  const currentPlayerIndex = useGameStore((s) => s.currentPlayerIndex);
  const turnCount = useGameStore((s) => s.turnCount);
  const turnPhase = useGameStore((s) => s.turnPhase);
  const rollDice = useGameStore((s) => s.rollDice);
  const localPlayerId = useGameStore(s => s.localPlayerId);
  const networkRole = useGameStore(s => s.networkRole);
  const connectedClients = useGameStore(s => s.connectedClients);
  const setIsGameLogOpen = useGameStore(s => s.setIsGameLogOpen);
  const chronoEndTime = useGameStore(s => s.chronoEndTime);
  const checkChronoExpired = useGameStore(s => s.checkChronoExpired);
  const turnTimeRemaining = useGameStore(s => s.turnTimeRemaining);
  const [isTradeModalOpen, setIsTradeModalOpen] = React.useState(false);
  const [chronoDisplay, setChronoDisplay] = useState<string | null>(null);
  const board = useGameStore(s => s.board);
  const winnerId = useGameStore(s => s.winnerId);
  const openDetail = useGameStore(s => s.setSelectedSpaceIdForDetail);
  const openProperties = useGameStore(s => s.setSelectedPlayerIdForProps);

  useEffect(() => {
    if (!chronoEndTime) { setChronoDisplay(null); return; }
    const update = () => {
      const remaining = chronoEndTime - Date.now();
      if (remaining <= 0) {
        setChronoDisplay('00:00');
        checkChronoExpired();
        return;
      }
      const m = Math.floor(remaining / 60000);
      const s = Math.floor((remaining % 60000) / 1000);
      setChronoDisplay(`${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [chronoEndTime]);

  const currentPlayer = players[currentPlayerIndex];
  // Determine if current player is controlled by a remote client (not the host)
  const isRemoteClientPlayer = connectedClients.some(c => c.playerId === currentPlayer?.id);
  // Host/local: controls non-bot players that are NOT remote clients
  // Client: controls only their own assigned player
  const isHostOrLocal = networkRole === 'host' || networkRole === 'local';
  const isLocalPlayerTurn = isHostOrLocal
    ? !currentPlayer?.isBot && !isRemoteClientPlayer
    : currentPlayer?.id === localPlayerId;
  const canRoll = turnPhase === 'WAITING_FOR_DICE' && isLocalPlayerTurn;
  const isGameOver = turnPhase === 'GAME_OVER';

  // Classement final par fortune (argent + biens)
  const winner = isGameOver ? players.find(p => p.id === winnerId) : null;
  const didIWin = !!winner && winner.id === localPlayerId;
  const ranking = isGameOver
    ? [...players].sort((a, b) => computeNetWorth(b, board) - computeNetWorth(a, board))
    : [];

  const me = players.find(p => p.id === localPlayerId);
  const canBuildNow = isLocalPlayerTurn && !!me && !isGameOver && buildableIds(me, board).length > 0;

  const isAuction = turnPhase === 'AUCTION';
  const status = !currentPlayer || isGameOver ? null
    : isAuction ? 'Vente aux enchères'
    : isLocalPlayerTurn ? 'À vous de jouer'
    : turnPhase === 'IN_DEBT' ? `${currentPlayer.name} cherche de l'argent`
    : turnPhase === 'IN_JAIL_DECISION' ? `${currentPlayer.name} est en prison`
    : `${currentPlayer.name} joue`;

  const roomCode = NetworkManager.getRoomCode();
  const card = (player: Player, variant: 'tag' | 'row' | 'me') => {
    const index = players.indexOf(player);
    return (
      <PlayerCard
        key={player.id}
        player={player}
        index={index}
        isActive={!isGameOver && index === currentPlayerIndex}
        variant={variant}
        timeLeft={!isAuction && index === currentPlayerIndex && turnTimeRemaining !== null && !player.isBot
          ? Math.min(1, turnTimeRemaining / TURN_TIMEOUT_MS) : null}
      />
    );
  };
  // Les adversaires dans l'ordre de jeu, en partant du joueur local
  const myIndex = me ? players.indexOf(me) : -1;
  const opponents = [...players.slice(myIndex + 1), ...players.slice(0, Math.max(0, myIndex))];
  const openMyDeeds = () => { if (localPlayerId) openProperties(localPlayerId); };

  const matchInfo = (
    <View style={[styles.matchInfo, isWide && styles.matchInfoWide]}>
      <Text style={styles.turnText}>Tour {turnCount}</Text>
      {roomCode ? <Text style={styles.roomText} selectable>{roomCode}</Text> : null}
      {chronoDisplay && (
        <Text style={[styles.turnText, chronoDisplay <= '00:30' && styles.chronoUrgent]}>{chronoDisplay}</Text>
      )}
    </View>
  );

  const tabs = (
    <>
      <SettingsButton wide={isWide} />
      <Tab wide={isWide} icon="handshake" label="Échange" onPress={() => setIsTradeModalOpen(true)} />
      <Tab wide={isWide} icon="script-text" label="Journal" onPress={() => setIsGameLogOpen(true)} />
      <Tab wide={isWide} icon={isOverview ? 'magnify-plus' : 'map'} label={isOverview ? 'Suivre' : 'Plateau'} onPress={onToggleOverview} />
    </>
  );

  // Les dés se lancent en les touchant, ou avec le bouton juste dessous
  const dice = !isGameOver && (
    <TouchableOpacity
      style={styles.dice}
      onPress={() => rollDice(true)}
      disabled={!canRoll}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel="Lancer les dés"
    >
      <DiceDisplay size={isWide ? 100 : 60} totalAbove />
      {canRoll
        ? <View style={[styles.roll, isWide && styles.rollWide]}><Text style={[styles.rollText, isWide && styles.rollTextWide]}>Lancer</Text></View>
        : <Text style={[styles.statusText, isWide && styles.statusTextWide]} numberOfLines={2}>{status}</Text>}
    </TouchableOpacity>
  );

  return (
    <View style={styles.overlay} pointerEvents="box-none">
      {isWide ? (
        <>
          <View style={[styles.side, styles.sideLeft, { width: hud.left }]} pointerEvents="box-none">
            {matchInfo}
            <View style={styles.sideCards}>{opponents.map(p => card(p, 'row'))}</View>
            <View style={styles.spacer} pointerEvents="none" />
            {me && card(me, 'me')}
          </View>
          <View style={[styles.side, styles.sideRight, { width: hud.right }]} pointerEvents="box-none">
            <View style={styles.tabsWide}>{tabs}</View>
            <ScrollView style={styles.deeds} contentContainerStyle={styles.deedsContent} showsVerticalScrollIndicator={false}>
              {me && <DeedPiles playerId={me.id} onOpen={openDetail} />}
              {canBuildNow && <Button kind="primary" label="Construire" onPress={openMyDeeds} />}
            </ScrollView>
            {dice}
          </View>
        </>
      ) : (
        <>
          <View style={[styles.opponents, { top: topInset }]} pointerEvents="box-none">{opponents.map(p => card(p, 'tag'))}</View>
          <View style={[styles.tabs, { top: topInset + 82 }]} pointerEvents="box-none">
            {matchInfo}
            {tabs}
          </View>
          <View style={[styles.bottom, { bottom: bottomInset }]} pointerEvents="box-none">
            <View style={styles.mine} pointerEvents="box-none">
              {me && !isGameOver && <DeedFan playerId={me.id} width={Math.min(170, width - 160)} canBuild={canBuildNow} onPress={openMyDeeds} />}
              {me && <View style={styles.meCard}>{card(me, 'me')}</View>}
            </View>
            {dice}
          </View>
        </>
      )}

      {/* ─── Zone du plateau ─── */}
      <View
        style={[styles.boardArea, { left: hud.left, right: hud.right, top: isWide ? 0 : topInset + 84, bottom: isWide ? 16 : bottomInset + 142 }]}
        pointerEvents="box-none"
      >
        <EventToast top={isWide ? '30%' : 10} />
        <View style={styles.spacer} pointerEvents="none" />
        {turnPhase === 'IN_JAIL_DECISION' && isLocalPlayerTurn && <JailPanel />}
        {turnPhase === 'IN_DEBT' && isLocalPlayerTurn && <DebtPanel />}
        {isAuction && <AuctionPanel />}
      </View>

      {isGameOver && winner && (
        <View style={styles.gameOver}>
          <View style={styles.podium}>
            <TokenDisc avatar={winner.avatar} isBot={winner.isBot} color={playerColor(players.indexOf(winner))} size={92} />
            <Text style={styles.gameOverTitle}>{didIWin ? 'Vous avez gagné' : `${winner.name} l'emporte`}</Text>
            <View style={styles.ranking}>
              {ranking.map((p, i) => (
                <View key={p.id} style={[styles.rankingRow, p.id === localPlayerId && styles.rankingMe]}>
                  <Text style={styles.rankingPlace}>{i + 1}</Text>
                  <Text style={styles.rankingName} numberOfLines={1}>{p.name}</Text>
                  <Text style={styles.rankingWorth}>{p.isBankrupt ? 'Faillite' : formatCurrency(computeNetWorth(p, board))}</Text>
                </View>
              ))}
            </View>
            {/* Court délai : le toucher se termine avant le changement d'écran */}
            {isHostOrLocal
              ? <Button kind="primary" label="Nouvelle partie" onPress={() => setTimeout(() => useGameStore.getState().returnToRoomLobby(), 50)} />
              : <Text style={styles.gameOverWait}>L'hôte peut relancer une partie.</Text>}
            <Button label="Quitter" onPress={() => setTimeout(() => useGameStore.getState().resetToLobby(), 50)} />
          </View>
        </View>
      )}

      {didIWin && <Confetti />}

      {/* ─── PROPERTY MODAL (full-screen overlay for human decisions) ─── */}
      <PropertyModal />

      {/* ─── DISCONNECT MODAL (blocks screen on connection loss) ─── */}
      <DisconnectModal />
      <GameLogPanel />
      <PlayerPropertiesModal />
      <PropertyDetailModal />
      <CardModal />
      <TradeModal 
        visible={isTradeModalOpen} 
        onClose={() => setIsTradeModalOpen(false)} 
        onCounterOffer={() => setIsTradeModalOpen(true)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 100 },
  spacer: { flex: 1 },

  // ─── Téléphone ───
  opponents: { position: 'absolute', left: 6, right: 6, zIndex: 30, flexDirection: 'row', justifyContent: 'center', gap: 5 },
  tabs: { position: 'absolute', right: 0, zIndex: 25, alignItems: 'flex-end', gap: 5 },
  bottom: { position: 'absolute', left: 8, right: 8, zIndex: 30, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  mine: { flexShrink: 1 },
  meCard: { width: 170, marginTop: 2 },

  // ─── Ordinateur ───
  side: { position: 'absolute', top: 0, bottom: 0, zIndex: 30, padding: 18 },
  sideLeft: { left: 0 },
  sideRight: { right: 0 },
  sideCards: { gap: 12 },
  tabsWide: { flexDirection: 'row', gap: 6 },
  deeds: { flex: 1, marginVertical: 14 },
  deedsContent: { flexGrow: 1, justifyContent: 'center', gap: 14 },

  // ─── Pièces ───
  matchInfo: {
    minWidth: 54, paddingHorizontal: 6, paddingVertical: 3, alignItems: 'center',
    borderTopLeftRadius: 4, borderBottomLeftRadius: 4, backgroundColor: COLORS.ink,
  },
  matchInfoWide: { alignSelf: 'flex-start', flexDirection: 'row', gap: 12, paddingHorizontal: 12, borderRadius: 4, marginBottom: 16 },
  turnText: { color: COLORS.onColor, fontSize: 16, fontFamily: FONTS.bold },
  roomText: { color: COLORS.onColor, fontSize: 13, fontFamily: FONTS.regular },
  chronoUrgent: { color: COLORS.yellow },
  tab: {
    width: 54, height: 48, alignItems: 'center', justifyContent: 'center',
    borderTopLeftRadius: 4, borderBottomLeftRadius: 4, backgroundColor: COLORS.paper, ...LIFT,
  },
  tabWide: { flex: 1, width: undefined, height: 56, borderRadius: 4 },
  tabLabel: { color: COLORS.ink, fontSize: 14, lineHeight: 16, fontFamily: FONTS.regular },

  dice: { alignItems: 'center', minWidth: 132 },
  roll: { alignSelf: 'stretch', minHeight: 44, marginTop: 4, alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS, backgroundColor: COLORS.green, ...LIFT },
  rollWide: { minHeight: 58, marginTop: 12 },
  rollText: { color: COLORS.onColor, fontSize: 24, fontFamily: FONTS.bold },
  rollTextWide: { fontSize: 32 },
  statusText: {
    minHeight: 30, marginTop: 8, maxWidth: 140, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 3, overflow: 'hidden',
    color: COLORS.onColor, backgroundColor: COLORS.ink, fontSize: 16, lineHeight: 20, fontFamily: FONTS.regular, textAlign: 'center',
  },
  statusTextWide: { maxWidth: '100%', fontSize: 20, lineHeight: 26, paddingHorizontal: 14, marginTop: 20 },
  boardArea: { position: 'absolute', alignItems: 'center', zIndex: 28 },

  // ─── Fin de partie ───
  gameOver: { ...StyleSheet.absoluteFillObject, zIndex: 40, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: COLORS.dim },
  podium: { width: '100%', maxWidth: 360, padding: 22, gap: 10, alignItems: 'stretch', borderRadius: RADIUS, backgroundColor: COLORS.paper },
  gameOverTitle: { color: COLORS.ink, fontSize: 34, fontFamily: FONTS.bold, textAlign: 'center' },
  ranking: { marginBottom: 8, borderTopWidth: 2, borderTopColor: COLORS.ink },
  rankingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  rankingMe: { backgroundColor: COLORS.yellow },
  rankingPlace: { width: 18, color: COLORS.ink, fontSize: 18, fontFamily: FONTS.bold },
  rankingName: { flex: 1, color: COLORS.ink, fontSize: 18, fontFamily: FONTS.regular },
  rankingWorth: { color: COLORS.ink, fontSize: 18, fontFamily: FONTS.bold },
  gameOverWait: { color: COLORS.inkSoft, fontSize: 17, fontFamily: FONTS.regular, textAlign: 'center' },
});
