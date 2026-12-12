import * as React from "react";
import { View, type ViewProps } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { cn } from "@/lib/utils";

/**
 * React Native Reusables Skeleton (copy-paste, owned) + shimmer
 * sweep: pulsing emerald-tinted block with a skewed light band —
 * loading that looks like the brand, not a grey void.
 */
function Skeleton({ className, style, ...props }: ViewProps & { className?: string }) {
  const opacity = useSharedValue(0.35);
  const sweep = useSharedValue(-1);
  React.useEffect(() => {
    opacity.value = withRepeat(
      withTiming(0.72, { duration: 900, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.System }),
      -1, true, undefined, ReduceMotion.System,
    );
    sweep.value = withRepeat(
      withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.System }),
      -1, false, undefined, ReduceMotion.System,
    );
    return () => {
      cancelAnimation(opacity);
      cancelAnimation(sweep);
    };
  }, [opacity, sweep]);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const shimmerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: sweep.value * 260 }],
    opacity: 0.35,
  }));
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={cn("overflow-hidden rounded-md border border-brand-bright/15 bg-secondary", className)}
      style={[style, animatedStyle]}
      {...props}
    >
      <View pointerEvents="none" className="absolute inset-0">
        <Animated.View
          className="absolute bottom-0 top-0 w-[90px] bg-brand-bright/20"
          style={[{ transform: [{ skewX: "-18deg" }] }, shimmerStyle]}
        />
      </View>
    </Animated.View>
  );
}

export { Skeleton };
