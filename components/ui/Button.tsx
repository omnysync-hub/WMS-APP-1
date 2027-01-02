import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Text,
  View,
  type GestureResponderEvent,
  type PressableProps,
} from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { colors, control, depth, space } from "@/constants/theme";
import { haptic } from "@/lib/haptics";

type Props = Omit<PressableProps, "children"> & {
  title: string;
  variant?: "primary" | "secondary" | "danger" | "ghost" | "outline" | "decline";
  loading?: boolean;
  icon?: ReactNode;
  /** Default lg — field technicians need big primary taps. */
  size?: "md" | "lg";
};

/**
 * The one button: 58/52dp tall (Fitts), instant press scale + colour
 * shift, a loading state that keeps its label (so the technician knows
 * WHAT is happening), and a disabled state that reads as unavailable
 * rather than merely faded. One primary per screen stands out;
 * secondary/ghost stay quiet (Von Restorff).
 */
export function Button({
  title,
  variant = "primary",
  loading,
  disabled,
  style,
  icon,
  size = "lg",
  onPress,
  accessibilityLabel,
  ...rest
}: Props) {
  const isLg = size === "lg";
  const unavailable = !!disabled && !loading;

  const backgroundFor = (pressed: boolean) => {
    if (unavailable) return colors.surfaceElevated;
    if (variant === "primary") return pressed ? colors.primaryPressed : colors.primary;
    if (variant === "danger") return pressed ? colors.dangerPressed : colors.danger;
    if (variant === "secondary") return pressed ? colors.surfacePressed : colors.surfaceElevated;
    return pressed ? colors.surfaceElevated : "transparent";
  };

  return (
    <PressableScale
      {...rest}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      disabled={disabled || loading}
      onPress={(event: GestureResponderEvent) => {
        if (disabled || loading) return;
        void haptic.press();
        onPress?.(event);
      }}
      style={({ pressed }) => [
        {
          backgroundColor: backgroundFor(pressed),
          // Crafted edge: filled buttons get a faint top highlight,
          // outlined buttons a quiet hairline — same geometry either way.
          borderColor:
            variant === "ghost" || variant === "secondary" || variant === "outline" || variant === "decline"
              ? colors.border
              : unavailable
                ? "transparent"
                : colors.highlight,
          borderWidth: 1,
          // Primary action carries a soft emerald depth shadow (pressed
          // state drops it, so the button feels physically pushed in).
          ...(variant === "primary" && !unavailable && !pressed ? depth.primary : null),
          paddingVertical: isLg ? 16 : 13,
          paddingHorizontal: space.lg,
          borderRadius: control.radius,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          gap: space.sm,
          minHeight: isLg ? control.buttonLg : control.buttonMd,
        },
        typeof style === "function" ? style({ pressed } as never) : style,
      ]}
    >
      {loading ? <ActivityIndicator color={colors.onPrimary} size="small" /> : icon ? <View>{icon}</View> : null}
      <Text
        maxFontSizeMultiplier={1.3}
        style={{
          color: unavailable ? colors.textDim : variant === "decline" ? "#FDA4AF" : colors.onPrimary,
          fontWeight: "800",
          letterSpacing: 0.2,
          fontSize: isLg ? 18 : 16,
          lineHeight: isLg ? 24 : 22,
          textAlign: "center",
          flexShrink: 1,
        }}
      >
        {title}
      </Text>
    </PressableScale>
  );
}
