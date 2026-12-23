import React from 'react';
import { Image, StyleSheet, View, Text } from 'react-native';
import { useGameStore } from '../../store/useGameStore';
import { TILE_ART } from '../../constants/tileArt';
import { COLORS, FONTS, LIFT, RADIUS } from '../../styles/theme';
import { Button } from './kit';

/** Choix du joueur local en prison : tenter un double, payer, ou jouer une carte. */
export const JailPanel = () => {
  const player = useGameStore((s) => s.players[s.currentPlayerIndex]);
  const payBail = useGameStore((s) => s.payBail);
  const useJailCard = useGameStore((s) => s.useJailCard);
  const rollForJailBreak = useGameStore((s) => s.rollForJailBreak);
  if (!player) return null;
  const attempt = player.jailTurns + 1;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Image source={TILE_ART['10']} style={styles.art} />
        <View style={styles.headerText}>
          <Text style={styles.title}>Vous êtes à Tsiafahy</Text>
          <Text style={styles.subtitle}>{attempt === 3 ? 'Dernière tentative' : `Tentative ${attempt} sur 3`}. Un double vous libère.</Text>
        </View>
      </View>
      <Button kind="primary" label="Tenter un double" onPress={() => rollForJailBreak()} />
      <View style={styles.row}>
        <Button style={styles.fill} label="Payer 50 AR" disabled={player.balance < 50} onPress={payBail} />
        {player.hasGetOutOfJailCard && <Button style={styles.fill} label="Jouer ma carte" onPress={useJailCard} />}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { width: 380, maxWidth: '96%', gap: 8, padding: 12, borderRadius: RADIUS, backgroundColor: COLORS.paper, ...LIFT },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  art: { width: 68, height: 68 },
  headerText: { flex: 1 },
  title: { color: COLORS.ink, fontSize: 24, fontFamily: FONTS.bold },
  subtitle: { color: COLORS.ink, fontSize: 17, lineHeight: 21, fontFamily: FONTS.regular },
  row: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
});
