import { Icon } from './Icon';
import React, { useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Modal } from 'react-native';
import { useGameStore } from '../../store/useGameStore';
import { COLORS, BORDER_RADIUS } from '../../styles/theme';
import { isMusicEnabled, isSfxEnabled, setMusicEnabled, setSfxEnabled } from '../../utils/soundPrefs';
import { playBgMusic, stopBgMusic } from '../../utils/soundEffects';
import { useSoloPause } from '../../hooks/useSoloPause';
import { HowToPlay } from './HowToPlay';
import { isFastMode, setFastMode } from '../../utils/gameSpeed';

/**
 * SettingsButton — Bouton "⚙️" qui ouvre le menu réglages
 * avec toggles Musique / Sons et options Quitter / Abandonner.
 */
export const SettingsButton = () => {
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

  return (
    <>
      <TouchableOpacity
        style={styles.settingsButton}
        accessibilityRole="button"
        accessibilityLabel="Menu"
        onPress={() => setShowMenu(true)}
        activeOpacity={0.7}
      >
        <Icon name="menu" style={styles.settingsIcon} />
      </TouchableOpacity>

      {/* Menu Modal */}
      <Modal
        visible={showMenu}
        transparent
        animationType="fade"
        onRequestClose={() => setShowMenu(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          onPress={() => setShowMenu(false)}
          activeOpacity={1}
        >
          <View style={styles.menuContent}>
            {/* Toggle Musique */}
            <TouchableOpacity style={styles.toggleRow} onPress={toggleMusic} activeOpacity={0.7}>
              <Icon name="music" style={styles.toggleIcon} />
              <Text style={styles.toggleLabel}>Musique</Text>
              <View style={[styles.toggleTrack, musicOn && styles.toggleTrackOn]}>
                <View style={[styles.toggleKnob, musicOn && styles.toggleKnobOn]} />
              </View>
            </TouchableOpacity>

            {/* Toggle Sons */}
            <TouchableOpacity style={styles.toggleRow} onPress={toggleSfx} activeOpacity={0.7}>
              <Icon name="volume-high" style={styles.toggleIcon} />
              <Text style={styles.toggleLabel}>Sons du jeu</Text>
              <View style={[styles.toggleTrack, sfxOn && styles.toggleTrackOn]}>
                <View style={[styles.toggleKnob, sfxOn && styles.toggleKnobOn]} />
              </View>
            </TouchableOpacity>

            {/* Vitesse : en ligne, tout le monde garde le même rythme */}
            {networkRole === 'local' && (
              <TouchableOpacity style={styles.toggleRow} onPress={toggleFast} activeOpacity={0.7}>
                <Icon name="lightning-bolt" style={styles.toggleIcon} />
                <Text style={styles.toggleLabel}>Jeu rapide</Text>
                <View style={[styles.toggleTrack, fastOn && styles.toggleTrackOn]}>
                  <View style={[styles.toggleKnob, fastOn && styles.toggleKnobOn]} />
                </View>
              </TouchableOpacity>
            )}

            <View style={styles.menuDivider} />

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setShowMenu(false);
                setShowHelp(true);
              }}
              activeOpacity={0.7}
            >
              <Icon name="help-circle" style={styles.menuIcon} />
              <Text style={styles.menuText}>Comment jouer</Text>
            </TouchableOpacity>

            {/* Abandonner */}
            {canForfeit && (
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setShowMenu(false);
                setShowForfeitConfirm(true);
              }}
              activeOpacity={0.7}
            >
              <Icon name="flag" style={styles.menuIcon} />
              <Text style={styles.menuText}>Abandonner</Text>
            </TouchableOpacity>
            )}

            {/* Quitter */}
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setShowMenu(false);
                setShowQuitConfirm(true);
              }}
              activeOpacity={0.7}
            >
              <Icon name="door-open" style={styles.menuIcon} />
              <Text style={styles.menuText}>Quitter la partie</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <HowToPlay visible={showHelp} onClose={() => setShowHelp(false)} doneLabel="Reprendre" />

      {/* Forfeit Confirmation Modal */}
      <Modal
        visible={showForfeitConfirm}
        transparent
        animationType="fade"
        onRequestClose={() => setShowForfeitConfirm(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Icon name="flag" style={styles.modalIcon} />
            <Text style={styles.modalTitle}>Abandonner la partie ?</Text>
            <Text style={styles.modalDescription}>
              Vos propriétés retourneront à la banque et vous serez éliminé. Cette action est irréversible.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => setShowForfeitConfirm(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.cancelText}>Annuler</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.confirmButton}
                onPress={handleForfeit}
                activeOpacity={0.8}
              >
                <Text style={styles.confirmText}>Abandonner</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Quit Confirmation Modal */}
      <Modal
        visible={showQuitConfirm}
        transparent
        animationType="fade"
        onRequestClose={() => setShowQuitConfirm(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Icon name="door-open" style={styles.modalIcon} />
            <Text style={styles.modalTitle}>Quitter la partie ?</Text>
            <Text style={styles.modalDescription}>
              {networkRole === 'local'
                ? 'Votre partie est sauvegardée. Vous pourrez la reprendre depuis l\'accueil.'
                : networkRole === 'client'
                ? 'Vous allez retourner à l\'accueil. La partie continuera sans vous.'
                : 'Vous allez retourner à l\'accueil. La partie sera perdue pour tous.'}
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => setShowQuitConfirm(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.cancelText}>Annuler</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.confirmButton, { backgroundColor: '#6A3E2F' }]}
                onPress={handleQuit}
                activeOpacity={0.8}
              >
                <Text style={styles.confirmText}>Quitter</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const TOGGLE_HEIGHT = 22;
const TOGGLE_WIDTH = 40;
const KNOB_SIZE = 18;

const styles = StyleSheet.create({
  settingsButton: {
    width: 38,
    height: 38,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  settingsIcon: {
    fontSize: 20,
    color: COLORS.white,
  },

  // ── Menu ──
  menuContent: {
    backgroundColor: '#2B120C',
    borderRadius: 16,
    paddingVertical: 8,
    width: 240,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 20,
    elevation: 15,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 20,
    gap: 12,
  },
  menuIcon: {
    fontSize: 18,
  },
  menuText: {
    color: COLORS.white,
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  menuDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    marginHorizontal: 12,
  },

  // ── Toggles ──
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 20,
    gap: 10,
  },
  toggleIcon: {
    fontSize: 18,
  },
  toggleLabel: {
    flex: 1,
    color: COLORS.white,
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  toggleTrack: {
    width: TOGGLE_WIDTH,
    height: TOGGLE_HEIGHT,
    borderRadius: TOGGLE_HEIGHT / 2,
    backgroundColor: 'rgba(255,255,255,0.15)',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  toggleTrackOn: {
    backgroundColor: COLORS.madaRed,
  },
  toggleKnob: {
    width: KNOB_SIZE,
    height: KNOB_SIZE,
    borderRadius: KNOB_SIZE / 2,
    backgroundColor: '#FFF',
    transform: [{ translateX: 0 }],
  },
  toggleKnobOn: {
    transform: [{ translateX: TOGGLE_WIDTH - KNOB_SIZE - 4 }],
  },

  // ── Modal ──
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#2B120C',
    borderRadius: 20,
    padding: 28,
    marginHorizontal: 30,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(225, 2, 20, 0.25)',
    shadowColor: '#E10214',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 15,
  },
  modalIcon: {
    fontSize: 48,
    marginBottom: 12,
  },
  modalTitle: {
    color: COLORS.white,
    fontSize: 20,
    fontFamily: 'LilitaOne_400Regular',
    textAlign: 'center',
    marginBottom: 10,
  },
  modalDescription: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  cancelButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
  },
  cancelText: {
    color: COLORS.white,
    fontFamily: 'Inter_700Bold',
    fontSize: 15,
  },
  confirmButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: '#E10214',
    alignItems: 'center',
  },
  confirmText: {
    color: COLORS.white,
    fontFamily: 'Inter_700Bold',
    fontSize: 15,
  },
});
