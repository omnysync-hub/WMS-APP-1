import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { colors, radius, tapMin, space } from "@/constants/theme";
import { haptic } from "@/lib/haptics";

const tones = {
  default: { bg: colors.surfaceElevated, border: colors.border },
  green: { bg: colors.primary, border: colors.primary },
  blue: { bg: "#2563EB", border: "#2563EB" },
  amber: { bg: "#D97706", border: "#D97706" },
  rose: { bg: "#BE123C", border: "#BE123C" },
} as const;

/** Full-width action bar — same shape as "I'm on site — start". */
export function JobQuickAction({
  title,
  subtitle,
  onPress,
  accent,
  icon,
  tone = "default",
}: {
  title: string;
  subtitle?: string;
  onPress: () => void;
  accent?: boolean;
  icon?: ReactNode;
  tone?: "default" | "green" | "blue" | "amber" | "rose";
  /** @deprecated always full-width */
  fullWidth?: boolean;
}) {
  const t = accent ? tones.green : tones[tone];

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
      onPress={() => {
        void haptic.tap();
        onPress();
      }}
      style={({ pressed }) => ({
        width: "100%",
        minHeight: 60,
        borderWidth: tone === "default" ? 1 : 0,
        borderColor: t.border,
        borderRadius: radius.lg,
        paddingVertical: space.lg,
        paddingHorizontal: space.lg,
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        backgroundColor: pressed && !accent && tone === "default" ? colors.surfacePressed : t.bg,
      })}
    >
      {icon ? (
        <View
          style={{
            width: 32,
            height: 32,
            flexShrink: 0,
            alignItems: "center",
            justifyContent: "center",
            minHeight: tapMin - 20,
          }}
        >
          {icon}
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text maxFontSizeMultiplier={1.3} style={{ color: colors.text, fontWeight: "800", fontSize: 17, lineHeight: 23 }}>
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              color: "rgba(255,255,255,0.78)",
              marginTop: 2,
              fontSize: 14,
              lineHeight: 20,
              fontWeight: "600",
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
}

export function JobQuickActionRow({ children }: { children: ReactNode }) {
  return <View style={{ gap: space.sm, marginTop: space.md }}>{children}</View>;
}
