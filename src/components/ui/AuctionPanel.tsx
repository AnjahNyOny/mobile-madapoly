import React from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Image } from 'react-native';
import { TURN_TIMEOUT_MS, useGameStore } from '../../store/useGameStore';
import { COLOR_GROUPS } from '../../constants';
import { TOKEN_IMAGES } from '../../constants/tokens';
import { playerColor } from '../../constants/players';
import { AUCTION_STEPS, getSpace } from '../../engine/rules';
import { useGameLayout } from '../../hooks/useGameLayout';
import { formatCurrency } from '../../utils/mathHelpers';
import { COLORS, FONTS, BORDER_RADIUS } from '../../styles/theme';
import { Icon } from './Icon';

/** Vente en cours, visible par tous. Les boutons n'apparaissent qu'au joueur local encore en lice. */
export const AuctionPanel = () => {
  const { isWide } = useGameLayout();
  const auction = useGameStore((s) => s.auction);
  const players = useGameStore((s) => s.players);
  const board = useGameStore((s) => s.board);
  const localPlayerId = useGameStore((s) => s.localPlayerId);
  const turnTimeRemaining = useGameStore((s) => s.turnTimeRemaining);
  const placeBid = useGameStore((s) => s.placeBid);
  const passAuction = useGameStore((s) => s.passAuction);
  const space = auction && getSpace(auction.spaceId);
  if (!auction || !space) return null;

  const me = players.find(p => p.id === localPlayerId);
  const isMyTurn = !!me && auction.turnId === me.id;
  const amIn = !!me && auction.activeIds.includes(me.id);
  const leader = players.find(p => p.id === auction.bidderId);
  const speaker = players.find(p => p.id === auction.turnId);

  const others = (space.color ? COLOR_GROUPS[space.color] : []).filter(id => id !== space.id);
  const completes = players.find(p => others.length > 0 && others.every(id => board[id]?.ownerId === p.id));
  const hint = !completes ? null
    : completes.id === me?.id ? 'Complète votre couleur'
    : `Complète la couleur de ${completes.name}`;

  const status = isMyTurn ? 'À vous d\'enchérir'
    : !me || me.isBankrupt ? `${speaker?.name} réfléchit`
    : !amIn ? 'Vous êtes hors de la vente'
    : leader?.id === me.id ? 'Vous menez la vente'
    : `${speaker?.name} réfléchit`;
  const timeLeft = speaker?.isBot || turnTimeRemaining === null ? null : Math.min(1, turnTimeRemaining / TURN_TIMEOUT_MS);

  return (
    <View style={[styles.container, isWide && styles.containerWide]} pointerEvents="auto">
      <View style={[styles.strip, { backgroundColor: space.color ?? COLORS.surfaceBorder }]} />
      <View style={styles.body}>
        <View style={styles.header}>
          <Icon name="gavel" size={26} color={COLORS.gold} />
          <View style={styles.headerText}>
            <Text style={styles.name} numberOfLines={2}>{space.name}</Text>
            <Text style={styles.price}>Prix normal : {formatCurrency(space.price ?? 0)}</Text>
          </View>
          <View style={styles.bidBox}>
            <Text style={styles.bid}>{auction.bid > 0 ? formatCurrency(auction.bid) : 'Sans offre'}</Text>
            {leader && <Text style={styles.leader} numberOfLines={1}>{leader.id === me?.id ? 'Vous' : leader.name}</Text>}
          </View>
        </View>
        {hint && <Text style={styles.hint}>{hint}</Text>}

        <View style={styles.bidders}>
          {players.map((p, i) => {
            const out = !auction.activeIds.includes(p.id);
            return (
              <View
                key={p.id}
                style={[styles.token, { borderColor: playerColor(i) }, p.id === auction.turnId && styles.tokenTurn, out && styles.tokenOut]}
                accessibilityLabel={`${p.name}${out ? ', hors de la vente' : ''}`}
              >
                {TOKEN_IMAGES[p.avatar]
                  ? <Image source={TOKEN_IMAGES[p.avatar]} style={styles.tokenImage} />
                  : <Icon name={p.isBot ? 'robot' : 'account'} size={18} color={COLORS.ink} />}
              </View>
            );
          })}
        </View>

        <Text style={[styles.status, isMyTurn && styles.statusMine]}>{status}</Text>
        <View style={styles.timer}>
          {timeLeft !== null && (
            <View style={[styles.timerFill, { width: `${timeLeft * 100}%` }, timeLeft < 0.35 && styles.timerLow]} />
          )}
        </View>

        {amIn && (
          <View style={styles.row}>
            {AUCTION_STEPS.map(step => {
              const amount = auction.bid + step;
              const enabled = isMyTurn && amount <= me.balance;
              return (
                <TouchableOpacity
                  key={step}
                  style={[styles.raise, !enabled && styles.disabled]}
                  disabled={!enabled}
                  onPress={() => placeBid(me.id, amount)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Proposer ${amount} AR`}
                >
                  <Text style={styles.raiseAmount}>{amount}</Text>
                  <Text style={styles.raiseStep}>+{step}</Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={[styles.pass, !isMyTurn && styles.disabled]}
              disabled={!isMyTurn}
              onPress={() => passAuction(me.id)}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <Text style={styles.passText}>Se retirer</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: 380,
    maxWidth: '96%',
    marginBottom: 8,
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.surfaceBorder,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
  },
  // Au-dessus des cases du bas, le plateau étant entier à l'écran
  containerWide: { marginBottom: '16%' },
  strip: { height: 8 },
  body: { padding: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerText: { flex: 1 },
  name: { color: COLORS.white, fontSize: 18, fontFamily: FONTS.display },
  price: { color: COLORS.textSecondary, fontSize: 12, fontFamily: 'Inter_400Regular', marginTop: 2 },
  bidBox: { alignItems: 'flex-end', maxWidth: '40%' },
  bid: { color: COLORS.gold, fontSize: 22, fontFamily: FONTS.display },
  leader: { color: COLORS.textSecondary, fontSize: 12, fontFamily: 'Inter_700Bold' },
  hint: { color: COLORS.gold, fontSize: 13, fontFamily: 'Inter_700Bold', marginTop: 8 },
  bidders: { flexDirection: 'row', justifyContent: 'center', gap: 4, marginTop: 12 },
  token: {
    width: 30, height: 30, borderRadius: 15, borderWidth: 2,
    alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.paper,
  },
  tokenTurn: { transform: [{ scale: 1.18 }], borderColor: COLORS.gold, borderWidth: 3 },
  tokenOut: { opacity: 0.3 },
  tokenImage: { width: 20, height: 20, resizeMode: 'contain' },
  status: { color: COLORS.textSecondary, fontSize: 14, fontFamily: 'Inter_700Bold', textAlign: 'center', marginTop: 10 },
  statusMine: { color: COLORS.white },
  timer: { height: 5, borderRadius: 3, marginTop: 8, overflow: 'hidden', backgroundColor: COLORS.background },
  timerFill: { height: '100%', borderRadius: 3, backgroundColor: COLORS.gold },
  timerLow: { backgroundColor: COLORS.danger },
  row: { flexDirection: 'row', gap: 6, marginTop: 12 },
  raise: {
    flex: 1, minHeight: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.gold, borderBottomWidth: 4, borderBottomColor: COLORS.goldDark,
  },
  raiseAmount: { color: COLORS.ink, fontSize: 18, fontFamily: FONTS.display },
  raiseStep: { color: COLORS.ink, fontSize: 11, fontFamily: 'Inter_700Bold' },
  pass: {
    flex: 1.2, minHeight: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.surfaceAlt, borderWidth: 1, borderColor: COLORS.surfaceBorder,
  },
  passText: { color: COLORS.white, fontSize: 13, fontFamily: 'Inter_700Bold' },
  disabled: { opacity: 0.4 },
});
