import type { ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View, type GestureResponderEvent, type PressableProps } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { Button as ReusablesButton } from "@/components/ui/reusables/button";
import { Text } from "@/components/ui/reusables/text";
import { colors } from "@/constants/theme";
import { haptic } from "@/lib/haptics";

type Props = Omit<PressableProps, "children"> & {
  title: string;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  loading?: boolean;
  icon?: ReactNode;
  size?: "md" | "lg";
};

const VARIANT = { primary: "default", secondary: "outline", danger: "destructive", ghost: "ghost" } as const;

/** Real React Native Reusables Button (NativeWind/cva) in branded
 *  dress: emerald gradient + glow primary, glass outline secondary,
 *  springy active scale. Same props/testIDs as production. */
export function Button({ title, variant = "primary", loading, disabled, style, icon, size = "lg", onPress, accessibilityLabel, testID }: Props) {
  const flat = StyleSheet.flatten(typeof style === "function" ? style({ pressed: false } as never) : style) ?? {};
  const fg = variant === "primary" ? colors.onPrimary : variant === "danger" ? colors.onError : variant === "ghost" ? colors.primary : colors.text;
  return (
    <ReusablesButton
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
      disabled={!!disabled || !!loading}
      variant={VARIANT[variant]}
      size={size === "lg" ? "lg" : "default"}
      className="overflow-hidden"
      style={flat}
      onPress={(e: GestureResponderEvent) => { if (disabled || loading) return; void haptic.press(); onPress?.(e); }}
    >
      {variant === "primary" && !disabled ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
            <Defs><LinearGradient id="btn" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#5CFFC4" /><Stop offset="0.55" stopColor="#2EE6A8" /><Stop offset="1" stopColor="#0E9F6E" />
            </LinearGradient></Defs>
            <Rect x="0" y="0" width="100" height="100" fill="url(#btn)" />
          </Svg>
          <View className="absolute left-6 right-6 top-0 h-px bg-white/70" />
        </View>
      ) : null}
      {loading ? <ActivityIndicator size="small" color={fg} /> : icon}
      <Text className={size === "lg" ? "text-[17px] font-extrabold" : "text-[15px] font-extrabold"} style={{ color: fg }}>
        {title}
      </Text>
    </ReusablesButton>
  );
}
