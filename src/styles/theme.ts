/**
 * Direction artistique « Terre rouge et lamba ».
 *   - la table est en latérite, la terre rouge de Madagascar ;
 *   - les panneaux sont en palissandre, un bois brun-rouge sombre ;
 *   - l'action principale est jaune raphia, l'achat est vert ravinala ;
 *   - la frise tissée (LambaBand) borde les panneaux principaux ;
 *   - titres et montants : lettrage peint des enseignes (FONTS.display).
 */
export const FONTS = {
  display: 'LilitaOne_400Regular',
};

export const COLORS = {
  // ── Drapeau ──
  madaRed: '#D0021B',
  madaGreen: '#1F8A4C',      // Vert ravinala
  madaWhite: '#FFFFFF',

  // ── Accents d'action ──
  primary: '#C4472B',        // Latérite vive
  primaryDark: '#8F2F1B',
  primaryGlow: '#C4472B44',
  gold: '#F5B83D',           // Raphia
  goldDark: '#B97A12',
  ink: '#2B120C',            // Texte posé sur le raphia ou le papier

  // ── Palissandre ──
  background: '#1D0D0A',
  backgroundAlt: '#28130F',
  surface: '#341A14',
  surfaceAlt: '#47261D',
  surfaceBorder: '#6A3E2F',

  // ── Table et papier ──
  table: '#A5472A',
  tableMotif: '#94401F',
  paper: '#FBF3E0',

  // ── Texte ──
  white: '#FFF8EA',
  text: '#FFF4DC',
  textSecondary: '#DDBFA1',
  textMuted: '#B8967C',

  // ── États ──
  success: '#5CC983',
  danger: '#F0604D',
  warning: '#F59E0B',

  // ── Legacy (rétrocompatibilité) ──
  secondary: '#1F8A4C',
  border: '#6A3E2F',
  boardBackground: '#F5F0E8',
  accent: '#F5B83D',
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

export const BORDER_RADIUS = {
  sm: 4,
  md: 8,
  lg: 16,
  xl: 24,
};
