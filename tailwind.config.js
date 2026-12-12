/** @type {import('tailwindcss').Config} */
/**
 * Variant B experiment (2026-12-12): NativeWind v4 + React Native
 * Reusables (shadcn-style). The shadcn token names (background,
 * foreground, card, primary, muted, accent, border, input, ring…)
 * are mapped onto the Workman dark-emerald brand so every owned
 * copy-paste component in components/ui/reusables/ restyles from
 * this one file. Obsidian green-black surfaces, electric emerald
 * primary, lime spark accent.
 */
module.exports = {
  darkMode: "class",
  content: ["./app/**/*.{js,jsx,ts,tsx}", "./components/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        border: "#1E3A2C",
        input: "#234434",
        ring: "#2EE6A8",
        background: "#050A08",
        foreground: "#EDFFF5",
        primary: {
          DEFAULT: "#2EE6A8",
          foreground: "#032117",
        },
        secondary: {
          DEFAULT: "#14301F",
          foreground: "#D9FBEA",
        },
        destructive: {
          DEFAULT: "#F7ACA1",
          foreground: "#531309",
        },
        muted: {
          DEFAULT: "#0E2417",
          foreground: "#A7C4B5",
        },
        accent: {
          DEFAULT: "#C6F16D",
          foreground: "#243B08",
        },
        popover: {
          DEFAULT: "#0A1B12",
          foreground: "#EDFFF5",
        },
        card: {
          DEFAULT: "#0B1712",
          foreground: "#EDFFF5",
        },
        brand: {
          DEFAULT: "#0D7A5F",
          dark: "#0A5F49",
          bright: "#2EE6A8",
          lime: "#C6F16D",
          deep: "#0B5C3B",
          obsidian: "#050A08",
          glass: "rgba(20,48,31,0.72)",
        },
        zinc: {
          950: "#09090B",
          900: "#18181B",
          800: "#27272A",
          700: "#3F3F46",
          400: "#A1A1AA",
          500: "#71717A",
        },
      },
      borderRadius: {
        lg: "18px",
        md: "14px",
        sm: "10px",
      },
    },
  },
  plugins: [],
};
