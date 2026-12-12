import { StyleSheet, View, type ViewProps, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  FadeInDown,
  LinearTransition,
  ReduceMotion,
} from "react-native-reanimated";
import { Card as PaperCard } from "react-native-paper";
import { layout, motion, radius, roles } from "@/constants/theme";

type Props = ViewProps & {
  entranceDelay?: number | false;
  layoutAnimation?: boolean;
};

const CONTENT_KEYS = [
  "flexDirection",
  "alignItems",
  "justifyContent",
  "gap",
  "rowGap",
  "columnGap",
  "padding",
  "paddingTop",
  "paddingBottom",
  "paddingLeft",
  "paddingRight",
  "paddingHorizontal",
  "paddingVertical",
] as const;

/**
 * Real Material 3 filled card (react-native-paper): surfaceContainer
 * fill, 12dp corners (M3 card spec), tonal elevation. Entrance uses M3
 * emphasized-decelerate easing. Caller layout styles keep working:
 * container keys (margin/flex/size) go to the card, content keys
 * (row/gap/padding) go to the padded inner view.
 */
export function Card({ style, entranceDelay = 0, layoutAnimation, children, ...rest }: Props) {
  const [e0, e1, e2, e3] = motion.easing.emphasizedDecelerate;
  const flat = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const containerStyle: ViewStyle = { ...flat };
  const contentStyle: ViewStyle = { padding: layout.cardPadding };
  for (const key of CONTENT_KEYS) {
    if (flat[key] != null) {
      (contentStyle as Record<string, unknown>)[key] = flat[key];
      delete (containerStyle as Record<string, unknown>)[key];
    }
  }
  return (
    <Animated.View
      entering={
        entranceDelay === false
          ? undefined
          : FadeInDown.withInitialValues({
              opacity: 0,
              transform: [{ translateY: motion.entranceOffset }],
            })
              .duration(motion.duration.medium2)
              .easing(Easing.bezier(e0, e1, e2, e3))
              .delay(Math.min(entranceDelay, 200))
              .reduceMotion(ReduceMotion.System)
      }
      layout={
        layoutAnimation
          ? LinearTransition.duration(motion.duration.medium2).reduceMotion(ReduceMotion.System)
          : undefined
      }
    >
      <PaperCard
        {...rest}
        mode="contained"
        style={[
          { backgroundColor: roles.surfaceContainer, borderRadius: radius.md },
          containerStyle,
        ]}
      >
        <View style={contentStyle}>{children}</View>
      </PaperCard>
    </Animated.View>
  );
}
