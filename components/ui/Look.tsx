import type { ReactNode } from "react";
import { Text, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { Camera, ChevronRight, Image as ImageIcon, Minus, Plus } from "lucide-react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { haptic } from "@/lib/haptics";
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

/** Label above a field. */
export function FieldLabel({ children, first }: { children: ReactNode; first?: boolean }) {
  return <Text style={{ color: colors.textMuted, fontSize: 15, lineHeight: 20, fontWeight: "600", marginTop: first ? 0 : space.lg + space.xs, marginBottom: space.sm }}>{children}</Text>;
}

/** Name on the left, value on the right. */
export function ValueRow({ label, value, divided, tone }: { label: string; value: string; divided?: boolean; tone?: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, minHeight: tapMin, paddingVertical: space.sm, borderTopWidth: divided ? 1 : 0, borderTopColor: colors.divider }}>
      <Text style={{ color: tone ?? colors.textMuted, fontSize: 15, lineHeight: 21, flexShrink: 1 }}>{label}</Text>
      <Text maxFontSizeMultiplier={1.25} style={{ color: tone ?? colors.text, fontSize: 15, lineHeight: 21, fontWeight: "600", textAlign: "right", flexShrink: 1, fontVariant: ["tabular-nums"] }}>{value}</Text>
    </View>
  );
}

/** Two dashed tiles: take a photo, or pick one. */
export function PhotoButtons({ onCamera, onGallery, busy }: { onCamera: () => void; onGallery: () => void; busy?: boolean }) {
  return (
    <View style={{ flexDirection: "row", gap: space.md }}>
      {([["Take photo", Camera, onCamera], ["Gallery", ImageIcon, onGallery]] as const).map(([title, Icon, onPress]) => (
        <PressableScale key={title} accessibilityLabel={title} disabled={busy} onPress={onPress} style={{ flex: 1, minHeight: 68, borderRadius: radius.md, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.border, alignItems: "center", justifyContent: "center", gap: space.xs, opacity: busy ? 0.5 : 1 }}>
          <Icon size={icon.row} strokeWidth={icon.stroke} color={colors.text} />
          <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: "600" }}>{title}</Text>
        </PressableScale>
      ))}
    </View>
  );
}

/** Number field with a big minus and plus. The number can also be typed. */
export function Stepper({ value, onText, onStep, label, placeholder, style }: { value: string; onText: (text: string) => void; onStep: (delta: 1 | -1) => void; label: string; placeholder?: string; style?: StyleProp<ViewStyle> }) {
  const button = (delta: 1 | -1) => (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${delta > 0 ? "Increase" : "Decrease"} ${label}`}
      onPress={() => {
        void haptic.select();
        onStep(delta);
      }}
      style={{ width: tapMin, height: tapMin, borderRadius: radius.sm, backgroundColor: colors.surfaceElevated, alignItems: "center", justifyContent: "center" }}
    >
      {delta > 0 ? <Plus size={icon.control} strokeWidth={icon.stroke} color={colors.text} /> : <Minus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />}
    </PressableScale>
  );
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: space.xs, padding: 3, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.input }, style]}>
      {button(-1)}
      <TextField
        accessibilityLabel={label}
        keyboardType="decimal-pad"
        value={value}
        onChangeText={onText}
        placeholder={placeholder}
        style={{ flex: 1, minWidth: 40, minHeight: tapMin, borderWidth: 0, backgroundColor: "transparent", textAlign: "center", fontSize: 17, fontWeight: "700", paddingVertical: 0, paddingHorizontal: 0 }}
      />
      {button(1)}
    </View>
  );
}
