export const colors = {
  bg: '#F6F5F1',
  surface: '#FFFFFF',
  border: '#E6E4DC',
  // Text field and search field boundary only (3:1); border stays for cards and dividers.
  fieldBorder: '#7F8A83',
  text: '#1F2A24',
  textMuted: '#465B4D',
  // Only allowed on colors.surface (4.51:1): tab bar inactive tint and input placeholders.
  mutedOnSurface: '#6B7A72',
  primary: '#5B8C6A',
  primaryDark: '#416B4E',
  primaryOn: '#FFFFFF',
  danger: '#B0544C',
  dangerOn: '#FFFFFF',
  status: {
    in_stock: '#5B8C6A',
    low: '#C48B2A',
    out: '#B0544C',
    // A status from a newer app version (KAN-338): neutral grey.
    unknown: '#7F8A83',
  },
  // Status words (4.5:1); status keeps the dot and the outlined badge border.
  statusText: {
    in_stock: '#416B4E',
    low: '#7D5310',
    out: '#963D36',
    unknown: '#465B4D',
  },
  statusBg: {
    in_stock: '#E3EEE5',
    low: '#F6E7CC',
    out: '#F1D9D6',
    unknown: '#E6E4DC',
  },
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radii = {
  sm: 6,
  md: 10,
  lg: 14,
  pill: 999,
} as const;

export const typography = {
  title: { fontSize: 26, fontWeight: '700' as const },
  heading: { fontSize: 18, fontWeight: '600' as const },
  body: { fontSize: 15, fontWeight: '400' as const },
  label: { fontSize: 13, fontWeight: '500' as const },
  small: { fontSize: 12, fontWeight: '400' as const },
} as const;

// KAN-120 (UX-06B, evaluation section 3): one spacing convention for form screens, in dp.
// Modals under a native header start at paddingTopHeader; screens without one at paddingTop.
export const formLayout = {
  paddingHorizontal: spacing.xl,
  paddingTop: spacing.xxl,
  paddingTopHeader: spacing.xl,
  paddingBottom: spacing.xxl,
  titleGap: spacing.xl,
  sectionGap: spacing.md,
  actionGap: spacing.md,
} as const;

export type StatusKey = 'in_stock' | 'low' | 'out';
