/** Workman Services brand tokens — mirrors ERP emerald/zinc palette */
export const colors = {
  primary: "#0D7A5F",
  primaryMuted: "#0A5F49",
  background: "#09090B",
  surface: "#1E1E22",
  /** Card/board fill — a step lighter than `surface` so boards read as
   *  clear panels against the near-black background (client graphics
   *  feedback 2026-12-11: boards/headings/fonts too weak/small). */
  surfaceCard: "#1E1E22",
  surfaceElevated: "#27272A",
  border: "#4B4B54",
  /** Card/board outline — stronger than the hairline `border`. */
  borderCard: "#4B4B54",
  text: "#FAFAFA",
  textMuted: "#B4B4BC",
  textDim: "#8E8E97",
  urgent: "#E11D48",
  high: "#F59E0B",
  success: "#10B981",
  warning: "#FBBF24",
  danger: "#F43F5E",
} as const;

/** Field-friendly spacing (multiples of 4). */
export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/**
 * Shared type scale — ONE hierarchy for every screen (client graphics
 * feedback 2026-12-11). Screen titles use `hero`, section headings use
 * `title`/`heading`, card titles use `heading`, body copy never goes
 * below `bodySmall` (14), and the smallest text anywhere is `caption`
 * (12.5). Inline font sizes in screens follow the same steps:
 * 12.5 caption · 13 secondary · 14 body/label · 15–16 emphasis ·
 * 17–19 card titles/figures · 22+ headings.
 */
export const type = {
  hero: { fontSize: 30, fontWeight: "900" as const, lineHeight: 36, letterSpacing: -0.5 },
  title: { fontSize: 23, fontWeight: "800" as const, lineHeight: 29, letterSpacing: -0.3 },
  heading: { fontSize: 18, fontWeight: "800" as const, lineHeight: 24 },
  subtitle: { fontSize: 16, fontWeight: "500" as const, lineHeight: 23 },
  body: { fontSize: 16, fontWeight: "500" as const, lineHeight: 24 },
  bodySmall: { fontSize: 14, fontWeight: "500" as const, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: "700" as const, lineHeight: 19 },
  caption: { fontSize: 12.5, fontWeight: "600" as const, lineHeight: 17 },
  overline: {
    fontSize: 12.5,
    fontWeight: "800" as const,
    lineHeight: 17,
    letterSpacing: 0.8,
    textTransform: "uppercase" as const,
  },
} as const;

export const radius = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  full: 999,
} as const;

/**
 * Board/card treatment shared by every panel: lighter fill, stronger
 * outline, generous padding. Style-only (no shadow/blur) so cheap
 * phones pay nothing for it.
 */
export const card = {
  backgroundColor: colors.surfaceCard,
  borderRadius: radius.lg,
  borderWidth: 1,
  borderColor: colors.borderCard,
  padding: 18,
} as const;

/** Minimum comfortable tap target for technicians. */
export const tapMin = 48;

export const GEOFENCE_RADIUS_M = 150;
