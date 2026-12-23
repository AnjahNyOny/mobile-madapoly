import React, { useState } from 'react';
import { Image, StyleSheet, View, Text, Modal } from 'react-native';
import { TILE_ART } from '../../constants/tileArt';
import { COLORS, FONTS, LIFT, RADIUS } from '../../styles/theme';
import { Button } from './kit';

const PAGES = [
  {
    art: '0', title: 'Lancez et avancez',
    text: 'Votre pion avance du total des dés. Un double vous fait rejouer, mais trois doubles de suite mènent en prison. Chaque passage par Départ rapporte 200 AR.',
  },
  {
    art: '39', title: 'Achetez des lieux',
    text: "Sur un lieu libre, vous pouvez l'acheter. Les autres joueurs vous paient ensuite un loyer quand ils s'y arrêtent.",
  },
  {
    art: '20', title: 'Enchérissez',
    text: 'Un lieu refusé est vendu aux enchères entre tous les joueurs. La case Misy sera aty met aussi en vente un lieu libre au hasard.',
  },
  {
    art: '27', title: 'Complétez une couleur',
    text: 'Avec tous les lieux d\'une même couleur, « Construire » apparaît sur vos titres. Les maisons multiplient les loyers : c\'est ainsi que l\'on gagne.',
  },
  {
    art: '38', title: 'Négociez',
    text: "Il vous manque un lieu ? Proposez un échange de terrains ou d'argent. Les bots négocient aussi.",
  },
  {
    art: '10', title: 'Restez en jeu',
    text: "À court d'argent, vendez des maisons ou hypothéquez un lieu dans vos titres. Si cela ne suffit pas, c'est la faillite.",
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
  const { art, title, text } = PAGES[page];
  const close = () => {
    setPage(0);
    onClose();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Image source={TILE_ART[art]} style={styles.art} resizeMode={['0', '10', '20'].includes(art) ? 'contain' : 'cover'} />
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.text}>{text}</Text>
          <Text style={styles.page}>{page + 1} sur {PAGES.length}</Text>
          <View style={styles.buttons}>
            {!isLast && <Button style={styles.fill} label="Passer" onPress={close} />}
            <Button style={styles.fill} kind="primary" label={isLast ? doneLabel : 'Suivant'} onPress={isLast ? close : () => setPage(page + 1)} />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: COLORS.dim },
  card: { width: '100%', maxWidth: 350, minHeight: 450, padding: 12, borderRadius: RADIUS, backgroundColor: COLORS.paper, ...LIFT },
  art: { width: '100%', height: 170 },
  title: { color: COLORS.ink, fontSize: 28, fontFamily: FONTS.bold, textAlign: 'center', marginTop: 14 },
  text: { flex: 1, color: COLORS.ink, fontSize: 18, lineHeight: 24, fontFamily: FONTS.regular, textAlign: 'center', marginTop: 6, paddingHorizontal: 8 },
  page: { color: COLORS.inkSoft, fontSize: 16, fontFamily: FONTS.regular, textAlign: 'center', marginVertical: 12 },
  buttons: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
});
