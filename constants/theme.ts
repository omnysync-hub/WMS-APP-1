/**
 * Material 3 Expressive design system (EXPERIMENT COPY — 2026-12-12).
 *
 * Built from Muhammad's three references: m3.material.io/components,
 * asimawdah/material-expressive-skill, gdlbo/material-skill. Values
 * follow the M3 spec (colour roles from an emerald seed, shape scale
 * 4/8/12/16/28/full, type roles, emphasized motion, state layers);
 * expressive treatment follows the skills' intensity budget — quiet
 * routine surfaces, clear navigation/selection, expressive primary
 * moments. Real components come from react-native-paper (MD3) themed
 * by constants/paperTheme.ts; this file is the shared token source so
 * every screen lifts together. Same screens/flows/words/testIDs.
 */

/** M3 dark colour roles generated around the Workman emerald seed. */
export const roles = {
  primary: "#5ED6A5",
  onPrimary: "#06301F",
  primaryContainer: "#0F5132",
  onPrimaryContainer: "#A7F3D0",
  secondary: "#B4CBC3",
  onSecondary: "#1F332C",
  secondaryContainer: "#38574D",
  onSecondaryContainer: "#D7EAE3",
  tertiary: "#B2D897",
  onTertiary: "#233B11",
  tertiaryContainer: "#476B2E",
  onTertiaryContainer: "#DEF1D0",
  error: "#F7ACA1",
  onError: "#531309",
  errorContainer: "#772E22",
  onErrorContainer: "#FBD6D0",
  surface: "#101412",
  surfaceDim: "#101412",
  surfaceBright: "#343D3A",
  surfaceContainerLowest: "#090B0B",
  surfaceContainerLow: "#171C1A",
  surfaceContainer: "#1E2422",
  surfaceContainerHigh: "#282F2D",
  surfaceContainerHighest: "#323937",
  onSurface: "#E2E9E6",
  onSurfaceVariant: "#B0BFB9",
  outline: "#83958E",
  outlineVariant: "#424D48",
  inverseSurface: "#DCE5E0",
  inverseOnSurface: "#21312C",
  inversePrimary: "#1F9369",
  scrim: "#000000",
  shadow: "#000000",
} as const;

/** M3 state-layer opacities (spec: hover .08, focus/pressed .12, dragged .16). */
export const stateLayer = {
  hover: 0.08,
  focus: 0.1,
  pressed: 0.1,
  dragged: 0.16,
  disabledContainer: 0.12,
  disabledContent: 0.38,
} as const;

/**
 * Legacy token names mapped onto M3 roles so all 56 themed files adopt
 * the expressive scheme without per-screen edits.
 */
export const colors = {
  ...roles,
  primary: roles.primary,
  primaryPressed: "#45C48F",
  primarySoft: roles.primaryContainer,
  primaryMuted: roles.inversePrimary,
  background: roles.surface,
  surface: roles.surfaceContainerLow,
  surfaceCard: roles.surfaceContainer,
  surfaceElevated: roles.surfaceContainerHigh,
  surfaceRaised: roles.surfaceContainerHighest,
  highlight: "rgba(255,255,255,0.08)",
  borderSubtle: roles.outlineVariant,
  surfacePressed: roles.surfaceContainerHighest,
  input: roles.surfaceContainerLow,
  border: roles.outline,
  borderCard: roles.outlineVariant,
  divider: roles.outlineVariant,
  focus: roles.primary,
  text: roles.onSurface,
  textMuted: roles.onSurfaceVariant,
  textDim: "#9FB0A4",
  onPrimary: roles.onPrimary,
  urgent: "#FF8FA3",
  high: "#F2C879",
  success: "#7BD88F",
  successBg: "#17301F",
  warning: "#F2C879",
  warningBg: "#3A2C10",
  danger: roles.error,
  dangerPressed: "#FF9D94",
  dangerBg: roles.errorContainer,
  infoBg: "#1C2A33",
} as const;

/** 8dp grid with 4dp half-steps (M3 spacing guidance). */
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

/**
 * M3 component geometry, field-sized: buttons keep Fitts heights but
 * take the expressive full (pill) shape; outlined fields take the
 * medium 12dp corner; chips stay full with a 48dp target.
 */
export const control = {
  buttonLg: 58,
  buttonMd: 52,
  input: 56,
  chip: 48,
  iconButton: 48,
  radius: 999,
  inputRadius: 12,
  chipRadius: 999,
} as const;

export const icon = {
  inline: 18,
  control: 20,
  row: 22,
  tab: 24,
  empty: 36,
  stroke: 2.2,
} as const;

/**
 * M3 motion: emphasized easing for expressive moments, standard for
 * routine utility; duration tokens from the spec (short 50-200,
 * medium 250-400, long 450-600). Springs keep press feedback physical.
 */
export const motion = {
  pressIn: 90,
  pressOut: 180,
  springPress: { damping: 26, stiffness: 340, mass: 0.7 },
  springEntrance: { damping: 24, stiffness: 200, mass: 0.9 },
  springPop: { damping: 18, stiffness: 320, mass: 0.6 },
  fast: 160,
  base: 300,
  slow: 450,
  entranceOffset: 12,
  pressedScale: 0.97,
  pressedOpacity: 0.92,
  stagger: 40,
  easing: {
    emphasized: [0.2, 0, 0, 1] as const,
    emphasizedDecelerate: [0.05, 0.7, 0.1, 1] as const,
    emphasizedAccelerate: [0.3, 0, 0.8, 0.15] as const,
    standard: [0.2, 0, 0, 1] as const,
    standardDecelerate: [0, 0, 0, 1] as const,
    standardAccelerate: [0.3, 0, 1, 1] as const,
  },
  duration: {
    short1: 50,
    short2: 100,
    short3: 150,
    short4: 200,
    medium1: 250,
    medium2: 300,
    medium3: 350,
    medium4: 400,
    long1: 450,
    long2: 500,
    long3: 550,
    long4: 600,
  },
} as const;

/**
 * M3 type roles mapped to field sizes: display/headline for screen
 * identity, title for cards, body for reading, label for controls.
 * Nothing below 12.5sp; body stays >=14sp for outdoor reading.
 */
export const type = {
  hero: { fontSize: 34, fontWeight: "800" as const, lineHeight: 40, letterSpacing: -0.4 },
  title: { fontSize: 24, fontWeight: "700" as const, lineHeight: 30, letterSpacing: -0.2 },
  heading: { fontSize: 19, fontWeight: "700" as const, lineHeight: 25, letterSpacing: -0.1 },
  subtitle: { fontSize: 16, fontWeight: "500" as const, lineHeight: 23 },
  body: { fontSize: 16, fontWeight: "500" as const, lineHeight: 24, letterSpacing: 0.15 },
  bodySmall: { fontSize: 14, fontWeight: "500" as const, lineHeight: 20, letterSpacing: 0.15 },
  label: { fontSize: 14, fontWeight: "700" as const, lineHeight: 19, letterSpacing: 0.2 },
  caption: { fontSize: 12.5, fontWeight: "600" as const, lineHeight: 17, letterSpacing: 0.3 },
  overline: {
    fontSize: 12.5,
    fontWeight: "800" as const,
    lineHeight: 17,
    letterSpacing: 1.1,
    textTransform: "uppercase" as const,
  },
} as const;

/** M3 shape scale: xs 4, sm 8, md 12, lg 16, xl 28, full. */
export const radius = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 28,
  full: 999,
} as const;

/** Tonal elevation first; shadow only for real overlap. */
export const depth = {
  card: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 1,
  },
  raised: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.32,
    shadowRadius: 16,
    elevation: 6,
  },
  primary: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 2,
  },
} as const;

/** M3 filled-card treatment: surfaceContainer, large 16dp corners. */
export const card = {
  backgroundColor: roles.surfaceContainer,
  borderRadius: radius.lg,
  borderWidth: 0,
  borderColor: "transparent",
  padding: layout.cardPadding,
  ...depth.card,
} as const;

/** M3 outlined text-field base (Paper TextInput layers state on top). */
export const input = {
  backgroundColor: "transparent",
  borderWidth: 1,
  borderColor: roles.outline,
  borderRadius: control.inputRadius,
  color: roles.onSurface,
  fontSize: 16,
  lineHeight: 22,
  minHeight: control.input,
  paddingHorizontal: space.lg,
  paddingVertical: 14,
} as const;

export const tapMin = 48;

export const GEOFENCE_RADIUS_M = 150;
