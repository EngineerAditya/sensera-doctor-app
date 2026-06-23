// Sensera Doctor design system — same warm, quiet language as the patient app,
// re-accented in deep navy so the two apps are visibly distinct siblings.
//
// Palette philosophy (shared with the patient app):
// - Background is a warm off-white, not clinical pure white.
// - Text is a soft charcoal, not pure black.
// - One accent, used sparingly. Patient app = sage green; doctor app = navy.
//   Everything else lives in greyscale.

export const colors = {
  background: '#FBFAF7',
  surface: '#F4F1EA',
  surfaceMuted: '#EAE6DC',
  border: '#E6E2D6',
  borderStrong: '#CFCBBE',
  text: '#1A1A1A',
  textMuted: '#5E5D5A',
  textSubtle: '#A19E97',
  // Doctor accent — deep navy (patient app uses sage #4A8076).
  primary: '#1A365D',
  primaryLight: '#E6ECF4',
  danger: '#C24545',
  dangerLight: '#F5DCDC',
  white: '#FFFFFF',
  // Single semantic overlay/scrim, derived from the warm charcoal text colour.
  scrim: 'rgba(26,26,26,0.35)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  xxxl: 64,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  full: 999,
} as const;

// Typography scale — one source of truth for size/weight/spacing.
// Spread into a style: `{ ...theme.type.title }`.
export const type = {
  display: { fontSize: 32, fontWeight: '600', letterSpacing: -0.6 },
  dataXl: { fontSize: 48, fontWeight: '600', letterSpacing: -1 },
  dataLg: { fontSize: 44, fontWeight: '600', letterSpacing: -1 },
  data: { fontSize: 28, fontWeight: '600', letterSpacing: -0.5 },
  title: { fontSize: 22, fontWeight: '600', letterSpacing: -0.4 },
  heading: { fontSize: 18, fontWeight: '600', letterSpacing: -0.2 },
  body: { fontSize: 16, fontWeight: '400' },
  bodyStrong: { fontSize: 16, fontWeight: '600' },
  button: { fontSize: 16, fontWeight: '500', letterSpacing: 0.2 },
  caption: { fontSize: 13, fontWeight: '400' },
  label: { fontSize: 12, fontWeight: '500', letterSpacing: 0.3 },
} as const;

export const theme = { colors, spacing, radius, type };
