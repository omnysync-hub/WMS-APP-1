import type { ReactNode } from "react";
import { Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { ChevronRight } from "lucide-react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { colors, icon, radius, space, tapMin } from "@/constants/theme";

/** Softer reds and ambers that stay readable as small text on a dark card. */
export const tint = { newJob: "#FB7185", today: colors.high, week: "#7DD3FC" } as const;

/** One bar cut into shares. Empty shares take no room; all empty shows the plain track. */
export function SplitBar({ parts, label }: { parts: Array<{ value: number; color: string }>; label: string }) {
  const shown = parts.filter((p) => p.value > 0);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ flexDirection: "row", gap: space.xs, height: 8 }}>
      {(shown.length ? shown : [{ value: 1, color: colors.surfaceElevated }]).map((p, i) => (
        <View key={i} style={{ flexGrow: p.value, flexBasis: 0, minWidth: 8, borderRadius: radius.full, backgroundColor: p.color }} />
      ))}
    </View>
  );
}

/** Ring with words in the middle. `value` is 0 to 1. */
export function Ring({ value, color, size = 172, stroke = 13, children }: { value: number; color: string; size?: number; stroke?: number; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  const part = Math.max(0, Math.min(1, value));
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.surfaceElevated} strokeWidth={stroke} fill="none" />
        {part > 0 ? (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={[length * part, length]} fill="none" />
        ) : null}
      </Svg>
      {children}
    </View>
  );
}

/** Quiet square behind a leading icon. */
export function IconTile({ children }: { children: ReactNode }) {
  return (
    <View style={{ width: 42, height: 42, borderRadius: radius.md, flexShrink: 0, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" }}>
      {children}
    </View>
  );
}

/** A plain row that opens something. Use inside a Card. */
export function LinkRow({ title, onPress, divided, open }: { title: string; onPress: () => void; divided?: boolean; open?: boolean }) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={title}
      accessibilityState={open === undefined ? undefined : { expanded: open }}
      style={{ minHeight: tapMin + 4, flexDirection: "row", alignItems: "center", gap: space.md, borderTopWidth: divided ? 1 : 0, borderTopColor: colors.divider }}
    >
      <Text style={{ flex: 1, color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "500" }}>{title}</Text>
      <View style={{ transform: [{ rotate: open ? "90deg" : "0deg" }] }}>
        <ChevronRight size={icon.control} color={colors.textDim} strokeWidth={icon.stroke} />
      </View>
    </PressableScale>
  );
}
