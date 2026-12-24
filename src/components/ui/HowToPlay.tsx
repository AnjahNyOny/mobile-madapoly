import React, { useState } from 'react';
import { StyleSheet, View, Text, Modal, TouchableOpacity } from 'react-native';
import { Icon } from './Icon';
import { COLORS, BORDER_RADIUS } from '../../styles/theme';

const PAGES = [
  {
    icon: 'dice-multiple', title: 'Lancez et avancez',
    text: 'Votre pion avance du total des dés. Un double vous fait rejouer, mais trois doubles de suite mènent en prison. Chaque passage par Départ rapporte 200 AR.',
  },
  {
    icon: 'home', title: 'Achetez des lieux',
    text: "Sur un lieu libre, vous pouvez l'acheter. Les autres joueurs vous paient ensuite un loyer quand ils s'y arrêtent.",
  },
  {
    icon: 'gavel', title: 'Enchérissez',
    text: 'Un lieu refusé est vendu aux enchères entre tous les joueurs. La case Misy sera aty met aussi en vente un lieu libre au hasard.',
  },
  {
    icon: 'crane', title: 'Complétez une couleur',
    text: 'Avec tous les lieux d\'une même couleur, le bouton « Construire » apparaît. Les maisons multiplient les loyers : c\'est ainsi que l\'on gagne.',
  },
  {
    icon: 'handshake', title: 'Négociez',
    text: "Il vous manque un lieu ? Proposez un échange de terrains ou d'argent. Les bots négocient aussi.",
  },
  {
    icon: 'crown', title: 'Restez en jeu',
    text: "À court d'argent, vendez des maisons ou hypothéquez un lieu dans « Mes biens ». Si cela ne suffit pas, c'est la faillite.",
  },
];

interface HowToPlayProps {
  visible: boolean;
  onClose: () => void;
  /** Libellé du dernier bouton */
  doneLabel?: string;
}

export const HowToPlay = ({ visible, onClose, doneLabel = 'Compris' }: HowToPlayProps) => {
  const [page, setPage] = useState(0);
  if (!visible) return null;
  const isLast = page === PAGES.length - 1;
  const { icon, title, text } = PAGES[page];
  const close = () => {
    setPage(0);
    onClose();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Icon name={icon} size={64} color={COLORS.gold} style={styles.icon} />
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.text}>{text}</Text>
          <View style={styles.dots}>
            {PAGES.map((p, i) => <View key={p.title} style={[styles.dot, i === page && styles.dotActive]} />)}
          </View>
          <TouchableOpacity style={styles.next} onPress={isLast ? close : () => setPage(page + 1)} activeOpacity={0.8}>
            <Text style={styles.nextText}>{isLast ? doneLabel : 'Suivant'}</Text>
          </TouchableOpacity>
          {!isLast && (
            <TouchableOpacity style={styles.skip} onPress={close} activeOpacity={0.7}>
              <Text style={styles.skipText}>Passer</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.75)' },
  card: {
    width: '100%',
    maxWidth: 360,
    minHeight: 400,
    padding: 24,
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.surfaceBorder,
    backgroundColor: COLORS.surface,
  },
  icon: { marginBottom: 12 },
  title: { color: COLORS.white, fontSize: 22, fontFamily: 'LilitaOne_400Regular', textAlign: 'center' },
  text: { flex: 1, color: '#DDBFA1', fontSize: 16, lineHeight: 24, fontFamily: 'Inter_400Regular', textAlign: 'center', marginTop: 12 },
  dots: { flexDirection: 'row', gap: 8, marginVertical: 18 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.surfaceBorder },
  dotActive: { width: 22, backgroundColor: COLORS.gold },
  next: { width: '100%', minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primary },
  nextText: { color: COLORS.white, fontSize: 16, fontFamily: 'Inter_700Bold' },
  skip: { minHeight: 44, paddingHorizontal: 20, marginTop: 4, alignItems: 'center', justifyContent: 'center' },
  skipText: { color: '#DDBFA1', fontSize: 14, fontFamily: 'Inter_600SemiBold' },
});
