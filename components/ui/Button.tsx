import type { ReactNode } from "react";
import { StyleSheet, View, type GestureResponderEvent, type PressableProps } from "react-native";
import { Button as TamaguiButton, Spinner } from "tamagui";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { brand, colors, control } from "@/constants/theme";
import { haptic } from "@/lib/haptics";

type Props = Omit<PressableProps, "children"> & {
  title: string;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  loading?: boolean;
  icon?: ReactNode;
  size?: "md" | "lg";
};

/** Real Tamagui Button in branded dress: emerald gradient + glow for
 *  primary, glass for secondary, spring press (Tamagui animation
 *  driver = Reanimated). Same props/testIDs as production. */
export function Button({ title, variant = "primary", loading, disabled, style, icon, size = "lg", onPress, accessibilityLabel, testID }: Props) {
  const isLg = size === "lg";
  const flat = StyleSheet.flatten(typeof style === "function" ? style({ pressed: false } as never) : style) ?? {};
  const bg = variant === "primary" ? colors.primary : variant === "danger" ? colors.error : variant === "secondary" ? brand.glass : "transparent";
  const fg = variant === "primary" ? colors.onPrimary : variant === "danger" ? colors.onError : variant === "ghost" ? colors.primary : colors.text;
  return (
    <TamaguiButton
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
      disabled={!!disabled || !!loading}
      transition="bouncy"
      scale="1 press:0.965"
      
      onPress={((e: GestureResponderEvent) => { if (disabled || loading) return; void haptic.press(); onPress?.(e); }) as never}
      height={isLg ? control.buttonLg : control.buttonMd}
      rounded={999}
      bg={bg}
      borderWidth={variant === "secondary" ? 1 : 0}
      borderColor={brand.glassBorder}
      px={22}
      opacity={disabled ? 0.45 : 1}
      shadowColor={variant === "primary" ? brand.gradient[0] : "#000000"}
      shadowOpacity={variant === "primary" ? 0.55 : 0.3}
      shadowRadius={variant === "primary" ? 18 : 8}
      shadowOffset={{ width: 0, height: 6 }}
            overflow="hidden"
      style={flat as never}
      icon={loading ? <Spinner size="small" color={fg} /> : icon ? <>{icon}</> : undefined}
      fontSize={isLg ? 17 : 15}
      fontWeight="800"
      color={fg}
    >
      {variant === "primary" && !disabled ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
            <Defs><LinearGradient id="btn" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#5CFFC4" /><Stop offset="0.55" stopColor="#2EE6A8" /><Stop offset="1" stopColor="#0E9F6E" />
            </LinearGradient></Defs>
            <Rect x="0" y="0" width="100" height="100" fill="url(#btn)" />
          </Svg>
        </View>
      ) : null}
      {title}
    </TamaguiButton>
  );
}
