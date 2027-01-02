import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { colors, layout, space, type } from "@/constants/theme";

/**
 * Section heading + optional guidance/action. One spacing rhythm for
 * grouped content (Gestalt proximity): the heading hugs its group, and
 * the group gets clear air above it.
 */
export function SectionHeader({
  title,
  subtitle,
  action,
  first = false,
  small = false,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  first?: boolean;
  /** Quiet label size, for short groups inside a page. */
  small?: boolean;
}) {
  return (
    <View
      style={{
        marginTop: first ? 0 : layout.section,
        marginBottom: layout.stack,
        flexDirection: "row",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: space.md,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, ...(small ? type.body : type.title), ...(small ? { color: colors.textMuted, fontWeight: "600" as const } : null) }}>{title}</Text>
        {subtitle ? (
          <Text style={{ color: colors.textMuted, marginTop: space.xs, ...type.subtitle }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {action}
    </View>
  );
}
