import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { colors, radius, space, type } from "@/constants/theme";

type Props = {
  title: string;
  subtitle?: string;
  right?: ReactNode;
};

/** Screen title + one plain-language “what to do” line. */
export function ScreenHeader({ title, subtitle, right }: Props) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-start",
        marginBottom: space.xl,
        gap: space.md,
      }}
    >
      <View style={{ flex: 1 }}>
        {/* Brand accent bar — every screen heading starts the same way. */}
        <View
          style={{
            width: 36,
            height: 4,
            borderRadius: radius.full,
            backgroundColor: colors.primary,
            marginBottom: space.sm,
          }}
        />
        <Text style={{ color: colors.text, ...type.hero }}>{title}</Text>
        {!!subtitle && (
          <Text style={{ color: colors.textMuted, marginTop: space.sm, ...type.subtitle }}>
            {subtitle}
          </Text>
        )}
      </View>
      {right}
    </View>
  );
}
