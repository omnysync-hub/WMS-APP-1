import { createTamagui } from "tamagui";
import { defaultConfig } from "@tamagui/config/v5";
import { animationsReanimated } from "@tamagui/config/animations-reanimated";

/**
 * Tamagui showcase theme — Workman emerald identity.
 * Real Tamagui design system (themes/tokens/animation driver =
 * Reanimated springs) re-skinned to the brand: deep green-black
 * surfaces, electric emerald accent, lime secondary spark.
 */
const dark = {
  ...defaultConfig.themes.dark,
  background: "#06120C",
  backgroundHover: "#0A1B12",
  backgroundPress: "#0E2417",
  backgroundFocus: "#0E2417",
  backgroundActive: "#14301F",
  color: "#EDFFF5",
  colorHover: "#FFFFFF",
  colorPress: "#D9FBEA",
  colorFocus: "#EDFFF5",
  borderColor: "rgba(140,255,205,0.20)",
  borderColorHover: "rgba(140,255,205,0.34)",
  borderColorFocus: "#2EE6A8",
  borderColorPress: "rgba(140,255,205,0.30)",
  placeholderColor: "#8FB3A1",
  accentBackground: "#2EE6A8",
  accentColor: "#032117",
};

export const tamaguiConfig = createTamagui({
  ...defaultConfig,
  animations: animationsReanimated,
  themes: {
    ...defaultConfig.themes,
    dark,
    dark_Button: { ...dark, background: "#2EE6A8", color: "#032117" },
    dark_Card: { ...dark, background: "#0E2417" },
    dark_Input: { ...dark, background: "#0A1B12" },
  },
  settings: {
    ...defaultConfig.settings,
    defaultFont: "body",
  },
});

export type AppTamaguiConfig = typeof tamaguiConfig;
declare module "tamagui" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface TamaguiCustomConfig extends AppTamaguiConfig {}
}
export default tamaguiConfig;
