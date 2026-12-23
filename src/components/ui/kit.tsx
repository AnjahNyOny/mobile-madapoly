import React from 'react';
import { Image, Modal, ScrollView, StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { COLORS, FONTS, LIFT, RADIUS } from '../../styles/theme';
import { TOKEN_IMAGES } from '../../constants/tokens';
import { Icon } from './Icon';

type ButtonKind = 'primary' | 'plain' | 'danger';

/** Bouton du jeu : vert pour avancer, papier pour le reste, rouge pour renoncer définitivement. */
export const Button = ({ label, detail, onPress, kind = 'plain', disabled, style, accessibilityLabel }: {
  label: string;
  detail?: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) => {
  const color = disabled ? COLORS.inkSoft : kind === 'plain' ? COLORS.ink : COLORS.onColor;
  return (
    <TouchableOpacity
      style={[styles.button, disabled ? styles.disabled : styles[kind], style]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Text style={[styles.buttonText, { color }]}>{label}</Text>
      {detail ? <Text style={[styles.buttonDetail, { color }]}>{detail}</Text> : null}
    </TouchableOpacity>
  );
};

/** Pion d'un joueur sur sa pastille. */
export const TokenDisc = ({ avatar, isBot, color, size, out }: {
  avatar?: string; isBot?: boolean; color: string; size: number; out?: boolean;
}) => (
  <View style={[styles.disc, { width: size, height: size, borderRadius: size / 2, borderWidth: Math.max(2, size * 0.08), borderColor: color }]}>
    {out ? <Icon name="close-thick" size={size * 0.55} color={COLORS.red} />
      : avatar && TOKEN_IMAGES[avatar]
        ? <Image source={TOKEN_IMAGES[avatar]} style={{ width: size * 0.68, height: size * 0.68 }} resizeMode="contain" />
        : <Icon name={isBot ? 'robot' : 'account'} size={size * 0.6} color={COLORS.ink} />}
  </View>
);

/** Feuille de papier posée au-dessus de la partie. */
export const Sheet = ({ title, subtitle, onClose, children, footer, width = 460, scroll = true }: {
  title: string;
  subtitle?: string;
  /** Absent : la feuille ne se ferme que par ses boutons. */
  onClose?: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  scroll?: boolean;
}) => (
  <Modal visible transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.dim}>
      <View style={[styles.sheet, { maxWidth: width }]}>
        <View style={styles.sheetHeader}>
          <View style={styles.sheetTitles}>
            <Text style={styles.sheetTitle}>{title}</Text>
            {subtitle ? <Text style={styles.sheetSubtitle}>{subtitle}</Text> : null}
          </View>
          {onClose && (
            <TouchableOpacity style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer">
              <Icon name="close" size={24} color={COLORS.ink} />
            </TouchableOpacity>
          )}
        </View>
        {scroll
          ? <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetBody}>{children}</ScrollView>
          : <View style={styles.sheetBody}>{children}</View>}
        {footer ? <View style={styles.sheetFooter}>{footer}</View> : null}
      </View>
    </View>
  </Modal>
);

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: COLORS.green },
  danger: { backgroundColor: COLORS.red },
  plain: { backgroundColor: COLORS.paper, borderWidth: 1.5, borderColor: COLORS.ink },
  disabled: { backgroundColor: COLORS.paperAlt, borderWidth: 1.5, borderColor: COLORS.line },
  buttonText: { fontSize: 19, fontFamily: FONTS.bold, textAlign: 'center' },
  buttonDetail: { fontSize: 14, fontFamily: FONTS.regular, textAlign: 'center' },

  disc: { alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.paper },

  dim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: COLORS.dim },
  sheet: { width: '100%', maxHeight: '90%', borderRadius: RADIUS, backgroundColor: COLORS.paper, ...LIFT },
  sheetHeader: {
    flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingLeft: 18, paddingRight: 6,
    borderBottomWidth: 2, borderBottomColor: COLORS.ink,
  },
  sheetTitles: { flex: 1, paddingVertical: 10 },
  sheetTitle: { color: COLORS.ink, fontSize: 25, fontFamily: FONTS.bold },
  sheetSubtitle: { color: COLORS.inkSoft, fontSize: 16, fontFamily: FONTS.regular },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  sheetScroll: { flexGrow: 0, flexShrink: 1 },
  sheetBody: { padding: 18 },
  sheetFooter: { flexDirection: 'row', gap: 10, padding: 14, borderTopWidth: 1, borderTopColor: COLORS.line },
});
