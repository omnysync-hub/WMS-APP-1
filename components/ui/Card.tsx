import { StyleSheet, View, type ViewProps, type ViewStyle } from "react-native";
import Animated, { FadeInDown, LinearTransition, ReduceMotion } from "react-native-reanimated";
import { Card as ReusablesCard } from "@/components/ui/reusables/card";
import { layout, motion } from "@/constants/theme";

type Props = ViewProps & { entranceDelay?: number | false; layoutAnimation?: boolean };
const CONTENT_KEYS = ["flexDirection","alignItems","justifyContent","gap","rowGap","columnGap","padding","paddingTop","paddingBottom","paddingLeft","paddingRight","paddingHorizontal","paddingVertical"] as const;

/** Real React Native Reusables Card: obsidian glass board, lit
 *  emerald hairline, asymmetric cut corner, staggered spring
 *  entrance. Caller layout styles keep working. */
export function Card({ style, entranceDelay = 0, layoutAnimation, children, ...rest }: Props) {
  const flat = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const containerStyle: ViewStyle = { ...flat };
  const contentStyle: ViewStyle = { padding: layout.cardPadding };
  for (const key of CONTENT_KEYS) {
    if (flat[key] != null) { (contentStyle as Record<string, unknown>)[key] = flat[key]; delete (containerStyle as Record<string, unknown>)[key]; }
  }
  return (
    <Animated.View
      entering={entranceDelay === false ? undefined : FadeInDown.springify().damping(19).stiffness(210).delay(Math.min(entranceDelay, 240)).reduceMotion(ReduceMotion.System)}
      layout={layoutAnimation ? LinearTransition.duration(motion.duration.medium2).reduceMotion(ReduceMotion.System) : undefined}
    >
      <ReusablesCard {...rest} style={containerStyle}>
        <View pointerEvents="none" className="absolute left-5 right-10 top-0 h-px bg-brand-bright/50" />
        <View style={contentStyle}>{children}</View>
      </ReusablesCard>
    </Animated.View>
  );
}
