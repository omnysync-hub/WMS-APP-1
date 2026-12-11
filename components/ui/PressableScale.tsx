import { useState, type ReactNode } from "react";
import {
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type PressableStateCallbackType,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { motion } from "@/constants/theme";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, "children" | "style"> & {
  children?: ReactNode | ((state: PressableStateCallbackType) => ReactNode);
  style?: StyleProp<ViewStyle> | ((state: PressableStateCallbackType) => StyleProp<ViewStyle>);
  /** Scale while pressed. Keep close to 1: feedback, not a bounce. */
  scaleTo?: number;
  pressedOpacity?: number;
};

/**
 * The one press behaviour for tappable surfaces: instant scale + opacity
 * feedback on the UI thread (transform/opacity only, native driver via
 * Reanimated), easing out on release and honouring the system
 * reduce-motion setting. Doherty threshold: the technician sees the tap
 * register immediately, before any network or navigation work starts.
 */
export function PressableScale({
  children,
  style,
  scaleTo = motion.pressedScale,
  pressedOpacity = motion.pressedOpacity,
  disabled,
  onPressIn,
  onPressOut,
  accessibilityRole,
  ...rest
}: Props) {
  const [pressed, setPressed] = useState(false);
  const progress = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: 1 - progress.value * (1 - pressedOpacity),
    transform: [{ scale: 1 - progress.value * (1 - scaleTo) }],
  }));

  const animateTo = (value: number, duration: number) => {
    progress.value = withTiming(value, {
      duration,
      easing: value === 1 ? Easing.out(Easing.quad) : Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    });
  };

  const resolvedStyle =
    typeof style === "function" ? style({ pressed } as never) : style;
  const resolvedChildren =
    typeof children === "function" ? children({ pressed } as never) : children;

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      accessibilityRole={accessibilityRole ?? "button"}
      accessibilityState={{ disabled: !!disabled, ...(rest.accessibilityState ?? {}) }}
      onPressIn={(event: GestureResponderEvent) => {
        if (!disabled) {
          setPressed(true);
          animateTo(1, motion.pressIn);
        }
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        setPressed(false);
        animateTo(0, motion.pressOut);
        onPressOut?.(event);
      }}
      style={[resolvedStyle, animatedStyle]}
    >
      {resolvedChildren}
    </AnimatedPressable>
  );
}
