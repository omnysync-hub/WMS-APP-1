import { MD3DarkTheme, configureFonts, type MD3Theme } from "react-native-paper";
import { roles } from "@/constants/theme";

/**
 * Real Material Design 3 theme for react-native-paper (the Material
 * component library for React Native), seeded from Workman emerald.
 * Colour roles come from constants/theme.ts so Paper components and
 * spec-implemented surfaces share one scheme. Roundness 4 gives the
 * expressive corner scale Paper derives component shapes from.
 */
export const paperTheme: MD3Theme = {
  ...MD3DarkTheme,
  roundness: 4,
  colors: {
    ...MD3DarkTheme.colors,
    primary: roles.primary,
    onPrimary: roles.onPrimary,
    primaryContainer: roles.primaryContainer,
    onPrimaryContainer: roles.onPrimaryContainer,
    secondary: roles.secondary,
    onSecondary: roles.onSecondary,
    secondaryContainer: roles.secondaryContainer,
    onSecondaryContainer: roles.onSecondaryContainer,
    tertiary: roles.tertiary,
    onTertiary: roles.onTertiary,
    tertiaryContainer: roles.tertiaryContainer,
    onTertiaryContainer: roles.onTertiaryContainer,
    error: roles.error,
    onError: roles.onError,
    errorContainer: roles.errorContainer,
    onErrorContainer: roles.onErrorContainer,
    background: roles.surface,
    onBackground: roles.onSurface,
    surface: roles.surface,
    onSurface: roles.onSurface,
    surfaceVariant: roles.surfaceContainerHigh,
    onSurfaceVariant: roles.onSurfaceVariant,
    outline: roles.outline,
    outlineVariant: roles.outlineVariant,
    inverseSurface: roles.inverseSurface,
    inverseOnSurface: roles.inverseOnSurface,
    inversePrimary: roles.inversePrimary,
    elevation: {
      level0: "transparent",
      level1: roles.surfaceContainerLow,
      level2: roles.surfaceContainer,
      level3: roles.surfaceContainerHigh,
      level4: roles.surfaceContainerHigh,
      level5: roles.surfaceContainerHighest,
    },
    surfaceDisabled: "rgba(228,234,229,0.12)",
    onSurfaceDisabled: "rgba(228,234,229,0.38)",
    backdrop: "rgba(0,0,0,0.55)",
  },
  fonts: configureFonts({
    config: {
      displaySmall: { fontSize: 34, lineHeight: 40, fontWeight: "800", letterSpacing: -0.4 },
      headlineSmall: { fontSize: 24, lineHeight: 30, fontWeight: "700" },
      titleLarge: { fontSize: 20, lineHeight: 26, fontWeight: "700" },
      titleMedium: { fontSize: 16, lineHeight: 22, fontWeight: "700", letterSpacing: 0.15 },
      titleSmall: { fontSize: 14, lineHeight: 19, fontWeight: "700", letterSpacing: 0.2 },
      bodyLarge: { fontSize: 16, lineHeight: 24, fontWeight: "500", letterSpacing: 0.15 },
      bodyMedium: { fontSize: 14, lineHeight: 20, fontWeight: "500", letterSpacing: 0.15 },
      bodySmall: { fontSize: 12.5, lineHeight: 17, fontWeight: "500", letterSpacing: 0.3 },
      labelLarge: { fontSize: 15, lineHeight: 20, fontWeight: "700", letterSpacing: 0.2 },
      labelMedium: { fontSize: 12.5, lineHeight: 17, fontWeight: "700", letterSpacing: 0.4 },
      labelSmall: { fontSize: 12.5, lineHeight: 17, fontWeight: "700", letterSpacing: 0.5 },
    },
  }),
};
