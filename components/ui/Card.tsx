import { StyleSheet, View, type ViewProps, type ViewStyle } from "react-native";
import Animated, { FadeInDown, LinearTransition, ReduceMotion } from "react-native-reanimated";
import { Card as TamaguiCard } from "tamagui";
import { brand, layout, motion } from "@/constants/theme";

type Props = ViewProps & { entranceDelay?: number | false; layoutAnimation?: boolean };
const CONTENT_KEYS = ["flexDirection","alignItems","justifyContent","gap","rowGap","columnGap","padding","paddingTop","paddingBottom","paddingLeft","paddingRight","paddingHorizontal","paddingVertical"] as const;

/** Real Tamagui Card: glass emerald surface, asymmetric 26/26/26/10
 *  corners, lit border, staggered spring entrance. Caller layout
 *  styles keep working (container vs content keys split as before). */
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
      <TamaguiCard
        {...(rest as object)}
        transition="medium"
        bg={brand.glass}
        borderWidth={1}
        borderColor={brand.glassBorder}
        borderTopLeftRadius={26} borderTopRightRadius={26} borderBottomRightRadius={26} borderBottomLeftRadius={10}
        shadowColor="#000000" shadowOpacity={0.35} shadowRadius={14} shadowOffset={{ width: 0, height: 6 }}
                style={containerStyle as never}
      >
        <View style={contentStyle}>{children}</View>
      </TamaguiCard>
    </Animated.View>
  );
}
