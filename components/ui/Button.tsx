import type { ReactNode } from "react";
import { StyleSheet, type GestureResponderEvent, type PressableProps } from "react-native";
import { Button as PaperButton } from "react-native-paper";
import { colors, control } from "@/constants/theme";
import { haptic } from "@/lib/haptics";

type Props = Omit<PressableProps, "children"> & {
  title: string;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  loading?: boolean;
  icon?: ReactNode;
  size?: "md" | "lg";
};

/**
 * Real Material 3 button (react-native-paper) in expressive dress:
 * filled primary, tonal secondary, filled error, text ghost — full
 * pill shape, M3 state layers + ripple from Paper, field heights
 * (58/52dp) so technicians keep big targets. Same props/testIDs as
 * the production button; only the component underneath changed.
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
  testID,
}: Props) {
  const isLg = size === "lg";
  const mode =
    variant === "primary" || variant === "danger"
      ? "contained"
      : variant === "secondary"
        ? "contained-tonal"
        : "text";
  const flatStyle = StyleSheet.flatten(
    typeof style === "function" ? style({ pressed: false } as never) : style,
  );
  return (
    <PaperButton
      mode={mode}
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? title}
      disabled={!!disabled}
      loading={!!loading}
      icon={icon ? () => <>{icon}</> : undefined}
      buttonColor={variant === "danger" ? colors.error : undefined}
      textColor={
        variant === "danger"
          ? colors.onError
          : variant === "ghost"
            ? colors.primary
            : undefined
      }
      onPress={(event: GestureResponderEvent) => {
        if (disabled || loading) return;
        void haptic.press();
        onPress?.(event);
      }}
      style={[{ borderRadius: control.radius }, flatStyle]}
      contentStyle={{
        minHeight: isLg ? control.buttonLg : control.buttonMd,
        paddingHorizontal: 16,
      }}
      labelStyle={{
        fontSize: isLg ? 17 : 15,
        lineHeight: isLg ? 23 : 21,
        fontWeight: "700",
        letterSpacing: 0.2,
        marginVertical: 0,
      }}
    >
      {title}
    </PaperButton>
  );
}
