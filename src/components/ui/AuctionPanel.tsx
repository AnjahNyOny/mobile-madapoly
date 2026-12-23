import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { TURN_TIMEOUT_MS, useGameStore } from '../../store/useGameStore';
import { COLOR_GROUPS } from '../../constants';
import { playerColor } from '../../constants/players';
import { AUCTION_STEPS, getSpace } from '../../engine/rules';
import { useGameLayout } from '../../hooks/useGameLayout';
import { formatCurrency } from '../../utils/mathHelpers';
import { COLORS, FONTS, LIFT, RADIUS } from '../../styles/theme';
import { MiniDeed } from './DeedCard';
import { Button, TokenDisc } from './kit';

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
      <View style={styles.header}>
        <View style={styles.deed}><MiniDeed space={space} width={78} /></View>
        <View style={styles.headerText}>
          <Text style={styles.label}>Prix normal {formatCurrency(space.price ?? 0)}</Text>
          <Text style={styles.bid}>{auction.bid > 0 ? formatCurrency(auction.bid) : 'Aucune offre'}</Text>
          {leader && <Text style={styles.label} numberOfLines={1}>offerts par {leader.id === me?.id ? 'vous' : leader.name}</Text>}
          {hint && <Text style={styles.hint}>{hint}</Text>}
        </View>
      </View>

      <View style={styles.bidders}>
        {players.map((p, i) => {
          const out = !auction.activeIds.includes(p.id);
          return (
            <View
              key={p.id}
              style={[styles.bidder, p.id === auction.turnId && styles.bidderTurn, out && styles.bidderOut]}
              accessibilityLabel={`${p.name}${out ? ', hors de la vente' : ''}`}
            >
              <TokenDisc avatar={p.avatar} isBot={p.isBot} color={playerColor(i)} size={30} />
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
          <Button style={styles.pass} label="Se retirer" disabled={!isMyTurn} onPress={() => passAuction(me.id)} />
          {AUCTION_STEPS.map(step => {
            const amount = auction.bid + step;
            return (
              <Button
                key={step}
                kind="primary"
                style={styles.raise}
                label={`${amount}`}
                detail={`+${step}`}
                disabled={!isMyTurn || amount > me.balance}
                onPress={() => placeBid(me.id, amount)}
                accessibilityLabel={`Proposer ${amount} AR`}
              />
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { width: 380, maxWidth: '96%', padding: 12, borderRadius: RADIUS, backgroundColor: COLORS.paper, ...LIFT },
  // Au-dessus des cases du bas, le plateau étant entier à l'écran
  containerWide: { marginBottom: '20%' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  deed: { transform: [{ rotate: '-4deg' }] },
  headerText: { flex: 1 },
  label: { color: COLORS.inkSoft, fontSize: 17, fontFamily: FONTS.regular },
  bid: { color: COLORS.ink, fontSize: 36, lineHeight: 40, fontFamily: FONTS.bold },
  hint: { color: COLORS.green, fontSize: 16, fontFamily: FONTS.bold },
  bidders: { flexDirection: 'row', justifyContent: 'center', gap: 1, marginTop: 10 },
  bidder: { padding: 3, borderRadius: 20 },
  bidderTurn: { backgroundColor: COLORS.yellow },
  bidderOut: { opacity: 0.25 },
  status: { color: COLORS.inkSoft, fontSize: 17, fontFamily: FONTS.regular, textAlign: 'center', marginTop: 4 },
  statusMine: { color: COLORS.ink, fontFamily: FONTS.bold },
  timer: { height: 5, marginTop: 6, backgroundColor: COLORS.line },
  timerFill: { height: '100%', backgroundColor: COLORS.green },
  timerLow: { backgroundColor: COLORS.red },
  row: { flexDirection: 'row', gap: 6, marginTop: 10 },
  raise: { flex: 1, paddingHorizontal: 2 },
  pass: { flex: 1.3, paddingHorizontal: 4 },
});
