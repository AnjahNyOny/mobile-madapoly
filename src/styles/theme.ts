/**
 * Direction artistique « une vraie partie sur la table ».
 *   - la table est un lamba hoany rouge, avec son cadre et son proverbe ;
 *   - le plateau remplit l'écran, il n'y a ni barre ni panneau autour ;
 *   - l'interface est faite de pièces de jeu en papier : étiquettes de joueurs,
 *     titres de propriété, cartes, dés ;
 *   - les couleurs vives sont réservées aux joueurs, aux groupes et aux illustrations ;
 *   - une seule famille de caractères, étroite, comme sur un plateau imprimé.
 */
export const FONTS = {
  regular: 'BarlowCondensed_500Medium',
  bold: 'BarlowCondensed_700Bold',
};

export const COLORS = {
  // ── Encres ──
  ink: '#1D2B34',
  inkSoft: '#56636B',
  red: '#C4222A',
  green: '#177A41',
  yellow: '#F3B72E',

  // ── Papier ──
  paper: '#FFFDF6',
  paperAlt: '#F3ECDC',
  line: '#D8CDB6',
  onColor: '#FFFFFF',

  // ── Table ──
  cloth: '#A8232B',
  clothText: '#FFF6E4',
  dim: 'rgba(29, 12, 12, 0.62)',
};

/** Ombre portée d'une pièce posée sur la table. */
export const LIFT = {
  shadowColor: '#2A0709',
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.35,
  shadowRadius: 4,
  elevation: 5,
};

/** Coins à peine cassés, comme du carton découpé. */
export const RADIUS = 5;
