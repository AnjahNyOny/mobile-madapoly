import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, ScrollView, Image } from 'react-native';
import { TURN_TIMEOUT_MS, useGameStore } from '../../store/useGameStore';
import { COLORS, FONTS } from '../../styles/theme';
import { useGameLayout } from '../../hooks/useGameLayout';
import { Icon } from './Icon';
import { LambaBand } from './LambaBand';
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

/** En dessous de cette largeur, les cartes des joueurs défilent sur mobile. */
const MIN_CARD_WIDTH = 85;
const SCROLL_CARD_WIDTH = 92;

/** Bouton d'action : l'icône et son libellé sont cliquables. */
const BarButton = ({ icon, label, onPress, ready, large }: {
  icon: string; label: string; onPress: () => void; ready?: boolean; large?: boolean;
}) => (
  <TouchableOpacity
    style={[styles.barButton, large ? styles.barButtonLarge : styles.barButtonFill, large && ready && styles.barButtonReady]}
    onPress={onPress}
    activeOpacity={0.7}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    <Icon name={icon} size={26} color={ready ? COLORS.gold : COLORS.white} />
    <Text style={[styles.barLabel, ready && styles.barLabelReady]} numberOfLines={1}>{label}</Text>
  </TouchableOpacity>
);

/**
 * HUDLayer — interface posée sur le plateau (laisse passer le toucher ailleurs).
 *   Mobile : joueurs en haut, dés puis actions en bas.
 *   Ordinateur : joueurs à gauche, dés et actions à droite, plateau entier au centre.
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
  const openProperties = useGameStore(s => s.setSelectedPlayerIdForProps);
  const playersScrollRef = useRef<ScrollView>(null);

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
  const isMobileScroll = (width - 16) / players.length - 6 < MIN_CARD_WIDTH;

  // Classement final par fortune (argent + biens)
  const winner = isGameOver ? players.find(p => p.id === winnerId) : null;
  const didIWin = !!winner && winner.id === localPlayerId;
  const ranking = isGameOver
    ? [...players].sort((a, b) => computeNetWorth(b, board) - computeNetWorth(a, board))
    : [];

  const me = players.find(p => p.id === localPlayerId);
  const canBuildNow = isLocalPlayerTurn && !!me && !isGameOver && buildableIds(me, board).length > 0;

  // Garde la carte du joueur actif visible quand la liste dépasse l'écran
  useEffect(() => {
    playersScrollRef.current?.scrollTo({ x: Math.max(0, currentPlayerIndex * (SCROLL_CARD_WIDTH + 6) - 100), animated: true });
  }, [currentPlayerIndex]);

  const isAuction = turnPhase === 'AUCTION';
  const status = !currentPlayer || isGameOver ? null
    : isAuction ? { icon: 'gavel', text: 'Vente aux enchères' }
    : isLocalPlayerTurn ? { icon: 'account', text: 'À vous de jouer' }
    : turnPhase === 'IN_DEBT' ? { icon: 'cash-minus', text: `${currentPlayer.name} cherche de l'argent` }
    : turnPhase === 'IN_JAIL_DECISION' ? { icon: 'handcuffs', text: `${currentPlayer.name} est en prison` }
    : { icon: currentPlayer.isBot ? 'robot' : 'timer-sand', text: `${currentPlayer.name} joue` };

  const roomCode = NetworkManager.getRoomCode();
  const cards = players.map((player, index) => {
    const card = (
      <PlayerCard
        key={player.id}
        player={player}
        index={index}
        isActive={index === currentPlayerIndex}
        large={isWide}
        timeLeft={!isAuction && index === currentPlayerIndex && turnTimeRemaining !== null && !player.isBot
          ? Math.min(1, turnTimeRemaining / TURN_TIMEOUT_MS) : null}
      />
    );
    return !isWide && isMobileScroll
      ? <View key={player.id} style={{ width: SCROLL_CARD_WIDTH }}>{card}</View>
      : card;
  });

  const matchInfo = (
    <View style={[styles.matchInfo, isWide ? styles.matchInfoWide : styles.matchInfoFill]}>
      <Text style={styles.turnText}>Tour {turnCount}</Text>
      {roomCode ? <Text style={styles.roomText} selectable>{roomCode}</Text> : null}
      {chronoDisplay && (
        <View style={[styles.chrono, chronoDisplay <= '00:30' && styles.chronoUrgent]}>
          <Icon name="timer-outline" size={14} color={COLORS.ink} />
          <Text style={styles.chronoText}>{chronoDisplay}</Text>
        </View>
      )}
    </View>
  );

  const mainAction = canRoll && !isGameOver ? (
    <TouchableOpacity
      style={[styles.rollButton, isWide && styles.rollButtonLarge]}
      onPress={() => rollDice(true)}
      activeOpacity={0.8}
      accessibilityRole="button"
    >
      <Text style={[styles.rollText, isWide && styles.rollTextLarge]}>Lancer</Text>
    </TouchableOpacity>
  ) : status && (
    <View style={styles.status}>
      {isWide && <Icon name={status.icon} size={20} color={COLORS.gold} />}
      <Text style={styles.statusText} numberOfLines={2}>{status.text}</Text>
    </View>
  );

  const actions = {
    log: <BarButton large={isWide} icon="script-text" label="Journal" onPress={() => setIsGameLogOpen(true)} />,
    assets: (
      <BarButton
        large={isWide}
        icon={canBuildNow ? 'crane' : 'home-group'}
        label={canBuildNow ? 'Construire' : 'Biens'}
        ready={canBuildNow}
        onPress={() => localPlayerId && openProperties(localPlayerId)}
      />
    ),
    trade: <BarButton large={isWide} icon="handshake" label="Échange" onPress={() => setIsTradeModalOpen(true)} />,
    camera: (
      <BarButton
        large={isWide}
        icon={isOverview ? 'magnify-plus' : 'map'}
        label={isOverview ? 'Suivre' : 'Plateau'}
        onPress={onToggleOverview}
      />
    ),
  };

  return (
    <View style={styles.overlay} pointerEvents="box-none">
      {isWide ? (
        <>
          <View style={[styles.side, styles.sideLeft, { width: hud.left }]}>
            <View style={styles.brand}>
              <Image source={require('../../../assets/images/logo-lemur.webp')} style={styles.logo} resizeMode="contain" />
              <Text style={styles.brandText}>Madapoly</Text>
              <SettingsButton />
            </View>
            <LambaBand />
            {matchInfo}
            <ScrollView contentContainerStyle={styles.sideCards} showsVerticalScrollIndicator={false}>{cards}</ScrollView>
          </View>
          <View style={[styles.side, styles.sideRight, { width: hud.right }]}>
            <View style={styles.diceTray}><DiceDisplay size={86} totalAbove /></View>
            <LambaBand />
            <View style={styles.sideMain}>{mainAction}</View>
            <View style={styles.sideGrid}>{actions.assets}{actions.trade}{actions.log}{actions.camera}</View>
          </View>
        </>
      ) : (
        <>
          <View style={[styles.topBar, { paddingTop: topInset }]}>
            <View style={styles.topRow}>
              <Image source={require('../../../assets/images/logo-lemur.webp')} style={styles.logo} resizeMode="contain" />
              {matchInfo}
              <SettingsButton />
            </View>
            {isMobileScroll ? (
              <ScrollView
                ref={playersScrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.cardsScroll}
                contentContainerStyle={styles.cardsRow}
              >
                {cards}
              </ScrollView>
            ) : <View style={styles.cardsRow}>{cards}</View>}
            <LambaBand />
          </View>
          <View style={styles.bottomBar}>
            <LambaBand />
            <View style={[styles.controls, { paddingBottom: bottomInset }]}>
              {actions.log}
              {actions.assets}
              <View style={styles.mainSlot}>{mainAction}</View>
              {actions.trade}
              {actions.camera}
            </View>
          </View>
        </>
      )}

      {/* ─── Zone du plateau ─── */}
      <View
        style={[styles.boardArea, { left: hud.left, right: hud.right, top: isWide ? 0 : topInset + 116, bottom: isWide ? 16 : bottomInset + 82 }]}
        pointerEvents="box-none"
      >
        <EventToast top={isWide ? '24%' : 14} />
        <View style={styles.spacer} pointerEvents="none" />
        {turnPhase === 'IN_JAIL_DECISION' && isLocalPlayerTurn && <JailPanel />}
        {turnPhase === 'IN_DEBT' && isLocalPlayerTurn && <DebtPanel />}
        {isAuction && <AuctionPanel />}
        {!isWide && !isGameOver && !isAuction && <View pointerEvents="none"><DiceDisplay size={66} /></View>}
      </View>

      {isGameOver && winner && (
        <View style={styles.gameOverOverlay}>
        <View style={styles.gameOverBanner} pointerEvents="auto">
          <Icon name="crown" style={styles.gameOverCrown} />
          <Text style={styles.gameOverTitle}>{didIWin ? 'VICTOIRE !' : 'PARTIE FINIE'}</Text>
          <Text style={styles.gameOverName}>{didIWin ? 'Bravo !' : `${winner.name} l'emporte`}</Text>
          <View style={styles.ranking}>
            {ranking.map((p, i) => (
              <View key={p.id} style={styles.rankingRow}>
                <Text style={[styles.rankingText, p.id === localPlayerId && styles.rankingMe]} numberOfLines={1}>
                  {i + 1}. {p.name}
                </Text>
                <Text style={[styles.rankingText, p.id === localPlayerId && styles.rankingMe]}>
                  {p.isBankrupt ? 'Faillite' : formatCurrency(computeNetWorth(p, board))}
                </Text>
              </View>
            ))}
          </View>

          <View style={styles.gameOverActions}>
            {isHostOrLocal && (
              <TouchableOpacity 
                style={styles.gameOverBtn}
                activeOpacity={0.7}
                onPress={() => {
                  // Delay to let touch event finish before state change
                  setTimeout(() => useGameStore.getState().returnToRoomLobby(), 50);
                }}
              >
                <Text style={styles.gameOverBtnText}>NOUVELLE PARTIE</Text>
              </TouchableOpacity>
            )}
            {!isHostOrLocal && (
              <Text style={styles.gameOverWaitText}>En attente de l'hôte...</Text>
            )}
            <TouchableOpacity 
              style={[styles.gameOverBtn, styles.gameOverBtnSecondary]}
              activeOpacity={0.7}
              onPress={() => {
                // Delay to let touch event finish before state change
                setTimeout(() => useGameStore.getState().resetToLobby(), 50);
              }}
            >
              <Text style={styles.gameOverBtnTextSecondary}>QUITTER</Text>
            </TouchableOpacity>
          </View>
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

  // ─── Mobile ───
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 30, backgroundColor: COLORS.surface },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, height: 48 },
  logo: { width: 38, height: 38 },
  cardsScroll: { flexGrow: 0 },
  cardsRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 8, paddingTop: 4, paddingBottom: 8 },
  bottomBar: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 30, backgroundColor: COLORS.surface },
  controls: { flexDirection: 'row', alignItems: 'center', paddingTop: 8, paddingHorizontal: 4 },
  mainSlot: { flex: 1.9, minHeight: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },

  // ─── Ordinateur ───
  side: { position: 'absolute', top: 0, bottom: 0, zIndex: 30, backgroundColor: COLORS.surface },
  sideLeft: { left: 0 },
  sideRight: { right: 0 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  brandText: { flex: 1, color: COLORS.white, fontSize: 26, fontFamily: FONTS.display },
  sideCards: { gap: 10, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 20 },
  diceTray: { height: 190, alignItems: 'center', justifyContent: 'center', paddingTop: 30, backgroundColor: COLORS.table },
  sideMain: { minHeight: 110, justifyContent: 'center', paddingHorizontal: 16 },
  sideGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16 },

  // ─── Commun ───
  matchInfoFill: { flex: 1 },
  matchInfoWide: { paddingTop: 10 },
  matchInfo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 40 },
  turnText: { color: COLORS.white, fontSize: 18, fontFamily: FONTS.display },
  roomText: { color: COLORS.gold, fontSize: 14, fontFamily: 'Inter_700Bold' },
  chrono: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: COLORS.gold,
  },
  chronoUrgent: { backgroundColor: COLORS.danger },
  chronoText: { color: COLORS.ink, fontSize: 15, fontFamily: FONTS.display },
  boardArea: { position: 'absolute', alignItems: 'center', zIndex: 20 },
  spacer: { flex: 1 },

  barButtonFill: { flex: 1 },
  barButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', gap: 3 },
  barButtonLarge: {
    width: 119, minHeight: 78, borderRadius: 14,
    borderWidth: 1.5, borderColor: COLORS.surfaceBorder, backgroundColor: COLORS.surfaceAlt,
  },
  barButtonReady: { borderColor: COLORS.gold },
  barLabel: { color: COLORS.textSecondary, fontSize: 11, fontFamily: 'Inter_600SemiBold' },
  barLabelReady: { color: COLORS.gold },

  rollButton: {
    alignSelf: 'stretch', minHeight: 54, alignItems: 'center', justifyContent: 'center',
    borderRadius: 16, backgroundColor: COLORS.gold,
    borderBottomWidth: 5, borderBottomColor: COLORS.goldDark,
  },
  rollButtonLarge: { minHeight: 72, borderRadius: 18 },
  rollText: { color: COLORS.ink, fontSize: 24, fontFamily: FONTS.display },
  rollTextLarge: { fontSize: 32 },
  status: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  statusText: { flexShrink: 1, color: COLORS.white, fontSize: 14, fontFamily: 'Inter_600SemiBold', textAlign: 'center' },

  gameOverOverlay: {
    ...StyleSheet.absoluteFillObject, zIndex: 40, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(20, 8, 5, 0.6)',
  },
  // ─── GAME OVER BANNER ───
  gameOverBanner: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#341A14',
    paddingVertical: 24,
    paddingHorizontal: 40,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: '#F5B83D',
    // Gold glow
    shadowColor: '#F5B83D',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 30,
    elevation: 20,
  },
  gameOverCrown: {
    fontSize: 48,
    marginBottom: 8,
  },
  gameOverTitle: {
    color: '#F5B83D',
    fontSize: 28,
    fontFamily: 'LilitaOne_400Regular',
    letterSpacing: 2,
  },
  gameOverName: {
    color: COLORS.white,
    fontSize: 24,
    fontFamily: 'Inter_700Bold',
    marginTop: 8,
  },
  ranking: {
    width: 230,
    marginTop: 16,
    gap: 6,
  },
  rankingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  rankingText: {
    flexShrink: 1,
    color: '#DDBFA1',
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  rankingMe: {
    color: COLORS.gold,
  },
  gameOverActions: {
    marginTop: 24,
    width: '100%',
    alignItems: 'center',
    gap: 12,
  },
  gameOverBtn: {
    backgroundColor: COLORS.madaGreen,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 12,
    width: '100%',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  gameOverBtnSecondary: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderColor: 'rgba(255,255,255,0.1)',
  },
  gameOverBtnText: {
    color: COLORS.white,
    fontFamily: 'LilitaOne_400Regular',
    fontSize: 14,
    letterSpacing: 1,
  },
  gameOverBtnTextSecondary: {
    color: COLORS.textSecondary,
    fontFamily: 'Inter_700Bold',
    fontSize: 13,
    letterSpacing: 1,
  },
  gameOverWaitText: {
    color: COLORS.gold,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    marginBottom: 8,
  },

});
