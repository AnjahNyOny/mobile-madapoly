// Une couleur distincte pour chacun des 8 joueurs possibles.
const PLAYER_COLORS = ['#E10214', '#0069AF', '#128A43', '#F2B705', '#8E44AD', '#E8590C', '#0B9AA8', '#5D4037'];

export const playerColor = (index: number) => PLAYER_COLORS[index % PLAYER_COLORS.length];

/** Texte lisible posé sur la couleur du joueur. */
export const playerTextColor = (index: number) => (index % PLAYER_COLORS.length === 3 ? '#1A1A1A' : '#FFFFFF');
