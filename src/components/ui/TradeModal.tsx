import React, { useState, useMemo } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, TextInput } from 'react-native';

import { useSoloPause } from '../../hooks/useSoloPause';
import { useGameStore } from '../../store/useGameStore';
import { COLORS, FONTS, RADIUS } from '../../styles/theme';
import { playerColor } from '../../constants/players';
import { getSpace } from '../../engine/rules';
import { formatCurrency } from '../../utils/mathHelpers';
import { MiniDeed } from './DeedCard';
import { Button, Sheet, TokenDisc } from './kit';

interface TradeModalProps {
  visible: boolean;
  onClose: () => void;
  onCounterOffer?: () => void;
}

export const TradeModal = ({ visible, onClose, onCounterOffer }: TradeModalProps) => {
  const players = useGameStore(s => s.players);
  const board = useGameStore(s => s.board);
  const localPlayerId = useGameStore(s => s.localPlayerId);
  const activeTradeOffer = useGameStore(s => s.activeTradeOffer);
  const proposeTrade = useGameStore(s => s.proposeTrade);
  const respondToTrade = useGameStore(s => s.respondToTrade);
  const cancelTrade = useGameStore(s => s.cancelTrade);

  const localPlayer = players.find(p => p.id === localPlayerId);

  // Préparer une offre prend plus de 15 s : le jeu solo attend
  useSoloPause(visible && !activeTradeOffer, 'trade');

  // ── CREATE MODE STATE ──
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [offerMoney, setOfferMoney] = useState<string>('');
  const [requestMoney, setRequestMoney] = useState<string>('');
  const [offerProperties, setOfferProperties] = useState<string[]>([]);
  const [requestProperties, setRequestProperties] = useState<string[]>([]);

  // ── COMPUTED PROPERTIES FOR CREATE MODE ──
  const targetPlayer = players.find(p => p.id === selectedTargetId);

  const myProperties = useMemo(() => {
    return Object.keys(board).filter(id => board[id].ownerId === localPlayerId);
  }, [board, localPlayerId]);

  const targetProperties = useMemo(() => {
    if (!selectedTargetId) return [];
    return Object.keys(board).filter(id => board[id].ownerId === selectedTargetId);
  }, [board, selectedTargetId]);

  // Handle closing and resetting state
  const handleClose = () => {
    setSelectedTargetId(null);
    setOfferMoney('');
    setRequestMoney('');
    setOfferProperties([]);
    setRequestProperties([]);
    onClose();
  };

  const handlePropose = () => {
    if (!localPlayerId || !selectedTargetId) return;

    const offerVal = parseInt(offerMoney, 10) || 0;
    const reqVal = parseInt(requestMoney, 10) || 0;

    // Check balances
    if (localPlayer && localPlayer.balance < offerVal) {
      alert("Vous n'avez pas assez d'argent.");
      return;
    }

    if (targetPlayer && targetPlayer.balance < reqVal) {
      alert("Le joueur cible n'a pas assez d'argent.");
      return;
    }

    // Check houses
    const hasHouses = (props: string[]) => props.some(id => (board[id]?.houseCount || 0) > 0);
    if (hasHouses(offerProperties) || hasHouses(requestProperties)) {
      alert("Impossible d'échanger des propriétés avec des maisons. Vendez les maisons d'abord.");
      return;
    }

    proposeTrade({
      fromPlayerId: localPlayerId,
      toPlayerId: selectedTargetId,
      offerMoney: offerVal,
      offerProperties,
      requestMoney: reqVal,
      requestProperties,
    });
    handleClose();
  };

  const toggleProperty = (id: string, isOffer: boolean) => {
    if (isOffer) {
      setOfferProperties(prev => prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]);
    } else {
      setRequestProperties(prev => prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]);
    }
  };

  const handleCounterOffer = () => {
    if (!activeTradeOffer) return;
    
    // Switch sides
    setSelectedTargetId(activeTradeOffer.fromPlayerId);
    setOfferMoney(activeTradeOffer.requestMoney > 0 ? activeTradeOffer.requestMoney.toString() : '');
    setRequestMoney(activeTradeOffer.offerMoney > 0 ? activeTradeOffer.offerMoney.toString() : '');
    setOfferProperties([...activeTradeOffer.requestProperties]);
    setRequestProperties([...activeTradeOffer.offerProperties]);
    
    cancelTrade();
    onCounterOffer?.();
  };

  // ── RENDER RESPOND MODE ──
  if (activeTradeOffer) {
    // If I am the target, I can accept or reject
    const amITarget = activeTradeOffer.toPlayerId === localPlayerId;
    // If I am the proposer, I can cancel
    const amIProposer = activeTradeOffer.fromPlayerId === localPlayerId;

    if (!amITarget && !amIProposer) return null;

    const fromP = players.find(p => p.id === activeTradeOffer.fromPlayerId);
    const toP = players.find(p => p.id === activeTradeOffer.toPlayerId);

    const { offerMoney: gives, offerProperties: givesDeeds, requestMoney: asks, requestProperties: asksDeeds } = activeTradeOffer;
    return (
      <Sheet
        title={amITarget ? `${fromP?.name} vous propose un échange` : `Offre envoyée à ${toP?.name}`}
        footer={amITarget ? (
          <>
            <Button style={styles.fill} label="Refuser" onPress={() => respondToTrade(false)} />
            <Button style={styles.fill} label="Contre-offre" onPress={handleCounterOffer} />
            <Button style={styles.fill} kind="primary" label="Accepter" onPress={() => respondToTrade(true)} />
          </>
        ) : <Button style={styles.fill} label="Annuler l'offre" onPress={cancelTrade} />}
      >
        <TradeSide title={amITarget ? 'Vous recevez' : 'Vous donnez'} money={gives} deeds={givesDeeds} />
        <View style={styles.divider} />
        <TradeSide title={amITarget ? 'Vous donnez' : 'Vous recevez'} money={asks} deeds={asksDeeds} />
      </Sheet>
    );
  }

  // ── RENDER CREATE MODE ──
  if (!visible) return null;

  if (!targetPlayer) {
    return (
      <Sheet title="Échanger avec" onClose={handleClose} width={380}>
        <View style={styles.list}>
          {players.map((p, i) => p.id !== localPlayerId && !p.isBankrupt && (
            <TouchableOpacity key={p.id} style={styles.player} onPress={() => setSelectedTargetId(p.id)} activeOpacity={0.7} accessibilityRole="button">
              <TokenDisc avatar={p.avatar} isBot={p.isBot} color={playerColor(i)} size={44} />
              <Text style={styles.playerName}>{p.name}</Text>
              <Text style={styles.playerMoney}>{formatCurrency(p.balance)}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </Sheet>
    );
  }

  return (
    <Sheet
      title={`Échange avec ${targetPlayer.name}`}
      onClose={handleClose}
      footer={<><Button style={styles.fill} label="Annuler" onPress={handleClose} /><Button style={styles.fill} kind="primary" label="Proposer" onPress={handlePropose} /></>}
    >
      <OfferBuilder title="Vous donnez" max={localPlayer?.balance ?? 0} money={offerMoney} onMoney={setOfferMoney}
        owned={myProperties} selected={offerProperties} onToggle={id => toggleProperty(id, true)} />
      <View style={styles.divider} />
      <OfferBuilder title={`${targetPlayer.name} donne`} max={targetPlayer.balance} money={requestMoney} onMoney={setRequestMoney}
        owned={targetProperties} selected={requestProperties} onToggle={id => toggleProperty(id, false)} />
    </Sheet>
  );
};

/** Ce qu'un joueur met dans l'échange reçu ou envoyé. */
const TradeSide = ({ title, money, deeds }: { title: string; money: number; deeds: string[] }) => (
  <View>
    <Text style={styles.sideTitle}>{title}</Text>
    {money > 0 && <Text style={styles.money}>{formatCurrency(money)}</Text>}
    {money === 0 && deeds.length === 0 && <Text style={styles.empty}>Rien</Text>}
    <View style={styles.deeds}>
      {deeds.map(id => <MiniDeed key={id} space={getSpace(id)!} width={84} />)}
    </View>
  </View>
);

/** Choix de l'argent et des titres d'un côté de l'échange. */
const OfferBuilder = ({ title, max, money, onMoney, owned, selected, onToggle }: {
  title: string; max: number; money: string; onMoney: (value: string) => void;
  owned: string[]; selected: string[]; onToggle: (id: string) => void;
}) => (
  <View>
    <Text style={styles.sideTitle}>{title}</Text>
    <View style={styles.inputRow}>
      <TextInput
        style={styles.input}
        placeholder="0"
        placeholderTextColor={COLORS.inkSoft}
        keyboardType="numeric"
        value={money}
        onChangeText={onMoney}
        accessibilityLabel={`${title}, montant en ariary`}
      />
      <Text style={styles.empty}>AR, sur {formatCurrency(max)}</Text>
    </View>
    <View style={styles.deeds}>
      {owned.length === 0 && <Text style={styles.empty}>Aucun titre</Text>}
      {owned.map(id => <MiniDeed key={id} space={getSpace(id)!} width={84} selected={selected.includes(id)} onPress={() => onToggle(id)} />)}
    </View>
  </View>
);

const styles = StyleSheet.create({
  fill: { flex: 1, paddingHorizontal: 4 },
  divider: { height: 2, marginVertical: 18, backgroundColor: COLORS.ink },
  sideTitle: { color: COLORS.ink, fontSize: 21, fontFamily: FONTS.bold },
  money: { color: COLORS.green, fontSize: 32, fontFamily: FONTS.bold },
  empty: { color: COLORS.inkSoft, fontSize: 17, fontFamily: FONTS.regular },
  deeds: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  input: {
    width: 120, height: 48, paddingHorizontal: 12, borderRadius: RADIUS, borderWidth: 1.5, borderColor: COLORS.ink,
    color: COLORS.ink, fontSize: 22, fontFamily: FONTS.bold,
  },
  list: { marginVertical: -8 },
  player: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  playerName: { flex: 1, color: COLORS.ink, fontSize: 21, fontFamily: FONTS.bold },
  playerMoney: { color: COLORS.ink, fontSize: 18, fontFamily: FONTS.regular },
});
