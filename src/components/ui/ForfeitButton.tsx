import { Icon } from './Icon';
import React, { useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { useGameStore } from '../../store/useGameStore';
import { COLORS, FONTS, LIFT } from '../../styles/theme';
import { Button, Sheet } from './kit';
import { isMusicEnabled, isSfxEnabled, setMusicEnabled, setSfxEnabled } from '../../utils/soundPrefs';
import { playBgMusic, stopBgMusic } from '../../utils/soundEffects';
import { useSoloPause } from '../../hooks/useSoloPause';
import { HowToPlay } from './HowToPlay';
import { isFastMode, setFastMode } from '../../utils/gameSpeed';

/** Languette « Menu » : sons, vitesse, aide, abandon et sortie. */
export const SettingsButton = ({ wide = false }: { wide?: boolean }) => {
  const [showMenu, setShowMenu] = useState(false);
  const [showForfeitConfirm, setShowForfeitConfirm] = useState(false);
  const [showQuitConfirm, setShowQuitConfirm] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  useSoloPause(showMenu || showForfeitConfirm || showQuitConfirm || showHelp, 'menu');
  const [musicOn, setMusicOn] = useState(isMusicEnabled());
  const [sfxOn, setSfxOn] = useState(isSfxEnabled());
  const [fastOn, setFastOn] = useState(isFastMode());

  const forfeit = useGameStore((s) => s.forfeit);
  const resetToLobby = useGameStore((s) => s.resetToLobby);
  const turnPhase = useGameStore((s) => s.turnPhase);
  const localPlayerId = useGameStore((s) => s.localPlayerId);
  const networkRole = useGameStore((s) => s.networkRole);
  const players = useGameStore((s) => s.players);

  // Un joueur éliminé garde le menu : il doit pouvoir régler le son et quitter
  const canForfeit = turnPhase !== 'GAME_OVER' && !players.find(p => p.id === localPlayerId)?.isBankrupt;

  const toggleMusic = () => {
    const next = !musicOn;
    setMusicOn(next);
    setMusicEnabled(next);
    if (next) playBgMusic();
    else stopBgMusic();
  };

  const toggleSfx = () => {
    const next = !sfxOn;
    setSfxOn(next);
    setSfxEnabled(next);
  };

  const toggleFast = () => {
    setFastOn(!fastOn);
    setFastMode(!fastOn);
  };

  const handleForfeit = () => {
    setShowForfeitConfirm(false);
    setShowMenu(false);
    forfeit();
  };

  const handleQuit = () => {
    setShowQuitConfirm(false);
    setShowMenu(false);
    resetToLobby();
  };

  const ask = (setShow: (show: boolean) => void) => {
    setShowMenu(false);
    setShow(true);
  };

  return (
    <>
      <TouchableOpacity
        style={[styles.tab, wide && styles.tabWide]}
        accessibilityRole="button"
        accessibilityLabel="Menu"
        onPress={() => setShowMenu(true)}
        activeOpacity={0.75}
      >
        <Icon name="menu" size={21} color={COLORS.ink} />
        <Text style={styles.tabLabel}>Menu</Text>
      </TouchableOpacity>

      {showMenu && (
        <Sheet title="Menu" onClose={() => setShowMenu(false)} width={340}>
          <Toggle label="Musique" on={musicOn} onPress={toggleMusic} />
          <Toggle label="Sons du jeu" on={sfxOn} onPress={toggleSfx} />
          {/* Vitesse : en ligne, tout le monde garde le même rythme */}
          {networkRole === 'local' && <Toggle label="Jeu rapide" on={fastOn} onPress={toggleFast} />}
          <View style={styles.items}>
            <Button label="Comment jouer" onPress={() => ask(setShowHelp)} />
            {canForfeit && <Button label="Abandonner" onPress={() => ask(setShowForfeitConfirm)} />}
            <Button label="Quitter la partie" onPress={() => ask(setShowQuitConfirm)} />
          </View>
        </Sheet>
      )}

      <HowToPlay visible={showHelp} onClose={() => setShowHelp(false)} doneLabel="Reprendre" />

      {showForfeitConfirm && (
        <Confirm
          title="Abandonner la partie ?"
          text="Vos titres retournent à la banque et vous êtes éliminé. Ce choix est définitif."
          action="Abandonner"
          onCancel={() => setShowForfeitConfirm(false)}
          onConfirm={handleForfeit}
        />
      )}
      {showQuitConfirm && (
        <Confirm
          title="Quitter la partie ?"
          text={networkRole === 'local'
            ? "Votre partie est sauvegardée. Vous pourrez la reprendre depuis l'accueil."
            : networkRole === 'client'
              ? "Vous retournez à l'accueil. La partie continue sans vous."
              : "Vous retournez à l'accueil. La partie sera perdue pour tous."}
          action="Quitter"
          onCancel={() => setShowQuitConfirm(false)}
          onConfirm={handleQuit}
        />
      )}
    </>
  );
};

const Toggle = ({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) => (
  <TouchableOpacity style={styles.toggle} onPress={onPress} activeOpacity={0.7} accessibilityRole="switch" accessibilityState={{ checked: on }}>
    <Text style={styles.toggleLabel}>{label}</Text>
    <View style={[styles.track, on && styles.trackOn]}><View style={styles.knob} /></View>
  </TouchableOpacity>
);

const Confirm = ({ title, text, action, onCancel, onConfirm }: {
  title: string; text: string; action: string; onCancel: () => void; onConfirm: () => void;
}) => (
  <Sheet
    title={title}
    width={360}
    footer={<><Button style={styles.fill} label="Annuler" onPress={onCancel} /><Button style={styles.fill} kind="danger" label={action} onPress={onConfirm} /></>}
  >
    <Text style={styles.text}>{text}</Text>
  </Sheet>
);

const styles = StyleSheet.create({
  tab: {
    width: 54, height: 48, alignItems: 'center', justifyContent: 'center',
    borderTopLeftRadius: 4, borderBottomLeftRadius: 4, backgroundColor: COLORS.paper, ...LIFT,
  },
  tabWide: { flex: 1, width: undefined, height: 56, borderRadius: 4 },
  tabLabel: { color: COLORS.ink, fontSize: 14, lineHeight: 16, fontFamily: FONTS.regular },
  toggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  toggleLabel: { color: COLORS.ink, fontSize: 20, fontFamily: FONTS.regular },
  track: { width: 50, height: 28, padding: 3, borderRadius: 14, alignItems: 'flex-start', backgroundColor: COLORS.inkSoft },
  trackOn: { alignItems: 'flex-end', backgroundColor: COLORS.green },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: COLORS.paper },
  items: { gap: 8, marginTop: 18 },
  text: { color: COLORS.ink, fontSize: 19, lineHeight: 25, fontFamily: FONTS.regular },
  fill: { flex: 1 },
});
