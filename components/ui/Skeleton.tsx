import { useEffect } from "react";
import { Text, View, type DimensionValue, type ViewStyle } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { card, colors, layout, radius, space, type } from "@/constants/theme";

/** One pulsing placeholder block. Opacity only — cheap on weak GPUs. */
export function SkeletonBlock({
  width = "100%",
  height = 16,
  style,
}: {
  width?: DimensionValue;
  height?: number;
  style?: ViewStyle;
}) {
  const opacity = useSharedValue(0.35);

  useEffect(() => {
    opacity.value = withRepeat(
      withTiming(0.72, {
        duration: 900,
        easing: Easing.inOut(Easing.quad),
        reduceMotion: ReduceMotion.System,
      }),
      -1,
      true,
      undefined,
      ReduceMotion.System,
    );
    return () => cancelAnimation(opacity);
  }, [opacity]);

  const sweep = useSharedValue(-1);
  useEffect(() => {
    sweep.value = withRepeat(withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.System }), -1, false, undefined, ReduceMotion.System);
    return () => cancelAnimation(sweep);
  }, [sweep]);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const shimmerStyle = useAnimatedStyle(() => ({ transform: [{ translateX: sweep.value * 260 }], opacity: 0.35 }));

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          width,
          height,
          borderRadius: radius.md,
          backgroundColor: colors.surfaceElevated,
          borderWidth: 1,
          borderColor: colors.borderSubtle,
        },
        style,
        animatedStyle,
        { overflow: "hidden" },
      ]}
    >
      <Animated.View style={[{ position: "absolute", top: 0, bottom: 0, width: 90, backgroundColor: "rgba(140,255,205,0.22)", transform: [{ skewX: "-18deg" }] }, shimmerStyle]} />
    </Animated.View>
  );
}

/**
 * Loading state shaped like the content that is coming (boards with a
 * title line and two detail lines), so the screen never looks dead or
 * jumps when data lands. The label says what is loading and stays
 * available to screen readers while the blocks are hidden from them.
 */
export function LoadingCards({
  label = "Loading…",
  count = 3,
}: {
  label?: string;
  count?: number;
}) {
  return (
    <View accessibilityLabel={label} accessibilityState={{ busy: true }} style={{ gap: layout.stack }}>
      <Text style={{ color: colors.textMuted, ...type.bodySmall }}>{label}</Text>
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={[card, { gap: space.md }]}>
          <SkeletonBlock width="46%" height={20} />
          <SkeletonBlock width="82%" height={15} />
          <SkeletonBlock width="64%" height={15} />
        </View>
      ))}
    </View>
  );
}
