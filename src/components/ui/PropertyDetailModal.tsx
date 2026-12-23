import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useGameStore } from '../../store/useGameStore';
import { STATIC_BOARD, BoardSpace } from '../../constants';
import { calculateRent, hasMonopoly } from '../../utils/rentCalculator';
import { canBuild as ruleCanBuild, canMortgage as ruleCanMortgage, canSellHouse, unmortgageCost } from '../../engine/rules';
import { COLORS, FONTS, RADIUS } from '../../styles/theme';
import { DeedCard } from './DeedCard';
import { Button } from './kit';

const SPACE_HELP: Partial<Record<BoardSpace['type'], string>> = {
  start: 'Recevez 200 AR à chaque passage.',
  jail: 'Simple visite : rien à payer. En prison, sortez avec 50 AR, une carte ou un double.',
  'free-parking': 'Salle des ventes : un lieu libre, tiré au hasard, est mis aux enchères.',
  'go-to-jail': 'Direction Tsiafahy, sans passer par la case Départ.',
  'community-chest': 'Tirez une carte Magie-Magie.',
  chance: 'Tirez une carte Ankamantatra.',
  tax: 'Payez ce montant à la banque.',
};

export const PropertyDetailModal = () => {
  const selectedSpaceId = useGameStore(s => s.selectedSpaceIdForDetail);
  const setSelectedSpaceId = useGameStore(s => s.setSelectedSpaceIdForDetail);
  const board = useGameStore(s => s.board);
  const players = useGameStore(s => s.players);
  const localPlayerId = useGameStore(s => s.localPlayerId);
  const currentPlayerIndex = useGameStore(s => s.currentPlayerIndex);
  const buildHouse = useGameStore(s => s.buildHouse);
  const sellHouse = useGameStore(s => s.sellHouse);
  const mortgageProperty = useGameStore(s => s.mortgageProperty);
  const unmortgageProperty = useGameStore(s => s.unmortgageProperty);
  const networkRole = useGameStore(s => s.networkRole);
  const connectedClients = useGameStore(s => s.connectedClients);

  if (!selectedSpaceId) return null;

  const space = STATIC_BOARD.find(s => s.id === selectedSpaceId);
  if (!space) return null;

  const record = board[space.id];
  const owner = record?.ownerId ? players.find(p => p.id === record.ownerId) : null;
  const isOwned = !!owner;
  const isBuyable = ['property', 'railroad', 'utility'].includes(space.type);
  const isHostOrLocal = networkRole === 'host' || networkRole === 'local';
  const currentPlayer = players[currentPlayerIndex];
  const isRemoteClientPlayer = connectedClients.some(c => c.playerId === currentPlayer?.id);
  // isMine: host considers all their non-bot player properties as "theirs"
  const isMine = isHostOrLocal
    ? !!owner && owner.id === currentPlayer?.id && !owner.isBot && !isRemoteClientPlayer || owner?.id === localPlayerId
    : !!owner && owner.id === localPlayerId;
  const isMyTurn = isHostOrLocal
    ? !currentPlayer?.isBot && !isRemoteClientPlayer
    : currentPlayer?.id === localPlayerId;

  // Mêmes règles que le moteur : un bouton actif est toujours accepté
  const mine = isMine && isMyTurn ? owner : null;
  const hasMono = !!owner && !!space.color && hasMonopoly(owner.id, space.color, board);
  const canBuild = !!mine && ruleCanBuild(mine, space.id, board);
  const canSell = !!mine && canSellHouse(mine.id, space.id, board);
  const canMortgage = !!mine && ruleCanMortgage(mine.id, space.id, board);
  const canUnmortgage = !!mine && !!record.isMortgaged && mine.balance >= unmortgageCost(space);

  const close = () => setSelectedSpaceId(null);
  const houses = record?.houseCount ?? 0;
  // Ligne de loyer en vigueur sur le titre
  const sameType = Object.keys(board).filter(id => board[id].ownerId === owner?.id && STATIC_BOARD.find(s => s.id === id)?.type === space.type).length;
  const level = !isOwned || record.isMortgaged ? null : space.type === 'property' ? houses : sameType - 1;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <ScrollView style={styles.backdrop} contentContainerStyle={styles.scroll}>
      <Pressable style={styles.overlay} onPress={close}>
        {/* Un appui sur le titre ne ferme pas la fenêtre */}
        <Pressable style={styles.content}>
          <DeedCard space={space} level={level} help={SPACE_HELP[space.type]} stamp={record?.isMortgaged ? 'Hypothéqué' : undefined} />

          {isBuyable && (
            <View style={styles.owner}>
              <Text style={styles.ownerText}>
                {isOwned ? <>Appartient à <Text style={styles.strong}>{owner.name}</Text></> : 'Libre, à la banque'}
              </Text>
              {isOwned && space.type === 'property' && !record.isMortgaged && (
                <Text style={styles.ownerText}>
                  Loyer actuel <Text style={styles.strong}>{calculateRent(space, owner.id, houses, board, null)} AR</Text>
                </Text>
              )}
            </View>
          )}

          {isMine && space.price && (
            <View style={styles.actions}>
              {space.type === 'property' && !record.isMortgaged && (hasMono ? (
                <View style={styles.row}>
                  <Button style={styles.fill} label="Vendre maison" detail={`+${Math.floor((space.buildCost || 0) / 2)} AR`} disabled={!canSell} onPress={() => sellHouse(space.id)} />
                  <Button style={styles.fill} kind="primary" label="Construire" detail={`−${space.buildCost} AR`} disabled={!canBuild} onPress={() => buildHouse(space.id)} />
                </View>
              ) : <Text style={styles.hint}>Réunissez toute la couleur pour construire.</Text>)}
              {record.isMortgaged
                ? <Button kind="primary" label="Lever l'hypothèque" detail={`−${unmortgageCost(space)} AR`} disabled={!canUnmortgage} onPress={() => unmortgageProperty(space.id)} />
                : <Button label="Hypothéquer" detail={`+${Math.floor(space.price / 2)} AR`} disabled={!canMortgage} onPress={() => mortgageProperty(space.id)} />}
            </View>
          )}
          <Button label="Fermer" onPress={close} />
        </Pressable>
      </Pressable>
      </ScrollView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  backdrop: { backgroundColor: COLORS.dim },
  scroll: { flexGrow: 1 },
  content: { width: '100%', maxWidth: 300, gap: 8 },
  owner: { paddingVertical: 8, borderRadius: RADIUS, backgroundColor: COLORS.paperAlt },
  ownerText: { color: COLORS.ink, fontSize: 18, fontFamily: FONTS.regular, textAlign: 'center' },
  strong: { fontFamily: FONTS.bold },
  actions: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
  hint: { color: COLORS.clothText, fontSize: 16, fontFamily: FONTS.regular, textAlign: 'center' },
});
