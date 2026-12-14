/** Workman Services brand tokens — mirrors ERP emerald/zinc palette */
export const colors = {
  primary: "#0D7A5F",
  primaryPressed: "#0A644E",
  primarySoft: "#0C2A22",
  primaryMuted: "#0A5F49",
  background: "#09090B",
  surface: "#1E1E22",
  /** Card/board fill — a step lighter than `surface` so boards read as
   *  clear panels against the near-black background (client graphics
   *  feedback 2026-12-11: boards/headings/fonts too weak/small). */
  surfaceCard: "#1E1E22",
  surfaceElevated: "#27272A",
  /** Raised layer (sheets, menus, pressed boards) — one step above card. */
  surfaceRaised: "#2C2C32",
  /** 1px top-edge highlight that gives boards a crafted, lit-from-above feel. */
  highlight: "rgba(255,255,255,0.07)",
  /** Hairline for dividers inside boards (quieter than `border`). */
  borderSubtle: "#34343B",
  surfacePressed: "#303036",
  input: "#17171B",
  border: "#4B4B54",
  /** Card/board outline — stronger than the hairline `border`. */
  borderCard: "#4B4B54",
  divider: "#34343B",
  focus: "#34D399",
  text: "#FAFAFA",
  textMuted: "#B4B4BC",
  textDim: "#9A9AA3",
  /** Placeholder text only — clearly dimmer than a typed value
   *  (QA D4 2026-12-14: examples looked prefilled at textDim). */
  placeholder: "#6E6E78",
  onPrimary: "#FFFFFF",
  urgent: "#E11D48",
  high: "#F59E0B",
  success: "#10B981",
  successBg: "#0C2A22",
  warning: "#FBBF24",
  warningBg: "#3F2E12",
  danger: "#F43F5E",
  dangerPressed: "#BE123C",
  dangerBg: "#3F1D24",
  infoBg: "#1F2937",
} as const;

/** Field-friendly spacing (multiples of 4). */
export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 40,
} as const;

/**
 * One layout rhythm for every screen. Screens use `screen` horizontally,
 * sections are separated by `section`, cards/rows by `stack`, and tightly
 * related label/value pairs by `inline`. This is the Gestalt proximity
 * system: related things sit close, unrelated groups get clear air.
 */
export const layout = {
  screen: 20,
  screenTop: 20,
  screenBottom: 44,
  section: 28,
  stack: 12,
  inline: 8,
  cardPadding: 20,
  rowPadding: 16,
  headerGap: 24,
} as const;

/** Shared control geometry — Fitts's law sizes for gloved/outdoor use. */
export const control = {
  buttonLg: 58,
  buttonMd: 52,
  input: 54,
  chip: 48,
  iconButton: 48,
  radius: 16,
  inputRadius: 14,
  chipRadius: 999,
} as const;

/** One icon scale per role, so the same job never gets mixed sizes. */
export const icon = {
  inline: 18,
  control: 20,
  row: 22,
  tab: 25,
  empty: 36,
  stroke: 2.2,
} as const;

/**
 * Motion tokens. Entrances ease out, exits ease in, and every duration
 * stays inside the 150–300ms band: long enough to read as intentional,
 * short enough to feel instant (Doherty threshold) on cheap phones.
 * Animations built from these tokens use opacity/transform only.
 */
export const motion = {
  pressIn: 90,
  pressOut: 180,
  /** Restrained spring for press release / selection — expensive means
   *  no visible bounce: high damping, quick settle (~180ms). */
  springPress: { damping: 26, stiffness: 340, mass: 0.7 },
  /** Entrance spring for boards/banners: soft landing, no overshoot theatre. */
  springEntrance: { damping: 26, stiffness: 210, mass: 0.9 },
  /** Small-element spring (check marks, tab pill, toast icon). */
  springPop: { damping: 20, stiffness: 320, mass: 0.6 },
  fast: 160,
  base: 220,
  slow: 300,
  entranceOffset: 8,
  pressedScale: 0.985,
  pressedOpacity: 0.94,
  stagger: 35,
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
  hero: { fontSize: 30, fontWeight: "900" as const, lineHeight: 36, letterSpacing: -0.6 },
  title: { fontSize: 23, fontWeight: "800" as const, lineHeight: 29, letterSpacing: -0.4 },
  heading: { fontSize: 18, fontWeight: "800" as const, lineHeight: 24, letterSpacing: -0.2 },
  subtitle: { fontSize: 16, fontWeight: "500" as const, lineHeight: 23 },
  body: { fontSize: 16, fontWeight: "500" as const, lineHeight: 24 },
  bodySmall: { fontSize: 14, fontWeight: "500" as const, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: "700" as const, lineHeight: 19, letterSpacing: 0.15 },
  caption: { fontSize: 12.5, fontWeight: "600" as const, lineHeight: 17 },
  overline: {
    fontSize: 12.5,
    fontWeight: "800" as const,
    lineHeight: 17,
    letterSpacing: 1.0,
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
/**
 * Depth system — three layers only, so every screen agrees:
 * background (near-black) → card (board) → raised (sheets/menus).
 * Shadows are soft, short and used sparingly (boards + primary action
 * + overlays); Android elevation stays ≤3 on boards so cheap GPUs
 * never pay for blur. The 1px top highlight is the "expensive" detail:
 * boards look lit, not flat.
 */
export const depth = {
  card: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 2,
  },
  raised: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.32,
    shadowRadius: 16,
    elevation: 6,
  },
  primary: {
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 3,
  },
} as const;

export const card = {
  backgroundColor: colors.surfaceCard,
  borderRadius: radius.lg,
  borderWidth: 1,
  borderColor: colors.borderCard,
  borderTopColor: colors.highlight,
  padding: layout.cardPadding,
  ...depth.card,
} as const;


/** Shared text-field treatment; focus/error borders layer on top. */
export const input = {
  backgroundColor: colors.input,
  borderWidth: 1,
  borderColor: colors.border,
  borderRadius: control.inputRadius,
  color: colors.text,
  fontSize: 16,
  lineHeight: 22,
  minHeight: control.input,
  paddingHorizontal: space.lg,
  paddingVertical: 14,
} as const;

/** Minimum comfortable tap target for technicians. */
export const tapMin = 48;

export const GEOFENCE_RADIUS_M = 150;
