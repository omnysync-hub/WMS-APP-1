import { useState } from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { AlertCircle, CheckCircle2 } from "lucide-react-native";
import Animated, { ZoomIn, ReduceMotion } from "react-native-reanimated";
import { colors, icon, input as inputToken, motion, space, type } from "@/constants/theme";

type Props = TextInputProps & {
  label?: string;
  helper?: string;
  /** Error message; also switches the border to the error state. */
  error?: string | null;
  /** Explicit valid state (only where the screen already knows). */
  valid?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
};

const CONTAINER_KEYS = [
  "flex",
  "flexGrow",
  "flexShrink",
  "flexBasis",
  "width",
  "minWidth",
  "maxWidth",
  "alignSelf",
  "margin",
  "marginTop",
  "marginBottom",
  "marginLeft",
  "marginRight",
  "marginHorizontal",
  "marginVertical",
  "position",
  "top",
  "bottom",
  "left",
  "right",
] as const;

/**
 * The one text-field behaviour: shared geometry, a clear focus border,
 * error/valid borders with an icon + message that says what to do next,
 * and a visibly disabled state. Layout keys from the caller's style
 * (flex/width/margins) move to the wrapper so drop-in replacement never
 * breaks a row; every other prop — testID included — passes through.
 */
export function TextField({
  label,
  helper,
  error,
  valid,
  containerStyle,
  style,
  editable = true,
  onFocus,
  onBlur,
  placeholderTextColor,
  accessibilityLabel,
  ...rest
}: Props) {
  const [focused, setFocused] = useState(false);
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle & ViewStyle;
  const containerFromStyle: ViewStyle = {};
  const inputFromStyle: TextStyle = { ...flat };
  for (const key of CONTAINER_KEYS) {
    if (flat[key] != null) {
      (containerFromStyle as Record<string, unknown>)[key] = flat[key];
      delete (inputFromStyle as Record<string, unknown>)[key];
    }
  }

  const borderColor = error
    ? colors.danger
    : focused
      ? colors.focus
      : valid
        ? colors.success
        : undefined;

  return (
    <View style={[containerFromStyle, containerStyle]}>
      {label ? (
        <Text style={{ color: colors.textDim, marginBottom: space.xs, ...type.label }}>
          {label}
        </Text>
      ) : null}
      <View style={{ position: "relative", justifyContent: "center" }}>
        <TextInput
          {...rest}
          editable={editable}
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityState={{ disabled: !editable }}
          placeholderTextColor={placeholderTextColor ?? colors.placeholder}
          selectionColor={colors.focus}
          cursorColor={colors.focus}
          maxFontSizeMultiplier={1.35}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            inputToken,
            inputFromStyle,
            // Focus lifts the field one layer and rings it emerald;
            // geometry never changes, so rows never jump.
            focused && !error ? { backgroundColor: colors.surface } : null,
            borderColor ? { borderColor, borderWidth: 1.5 } : null,
            error || valid ? { paddingRight: 48 } : null,
            !editable ? { opacity: 0.55 } : null,
          ]}
        />
        {error || valid ? (
          <Animated.View
            pointerEvents="none"
            entering={ZoomIn.springify()
              .damping(motion.springPop.damping)
              .stiffness(motion.springPop.stiffness)
              .mass(motion.springPop.mass)
              .reduceMotion(ReduceMotion.System)}
            style={{ position: "absolute", right: space.lg, alignSelf: "center" }}
          >
            {error ? (
              <AlertCircle size={icon.control} color={colors.danger} />
            ) : (
              <CheckCircle2 size={icon.control} color={colors.success} />
            )}
          </Animated.View>
        ) : null}
      </View>
      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          style={{ color: colors.danger, marginTop: space.xs, ...type.bodySmall, fontWeight: "700" }}
        >
          {error}
        </Text>
      ) : helper ? (
        <Text style={{ color: colors.textDim, marginTop: space.xs, ...type.bodySmall }}>
          {helper}
        </Text>
      ) : null}
    </View>
  );
}
