import type { ViewProps } from "react-native";
import Animated, {
  FadeInDown,
  LinearTransition,
  ReduceMotion,
} from "react-native-reanimated";
import { card, motion } from "@/constants/theme";

type Props = ViewProps & {
  /** Entrance delay in ms; pass false for boards that must not move. */
  entranceDelay?: number | false;
  /** Animate height/position changes (expand/collapse groups). */
  layoutAnimation?: boolean;
};

/**
 * Shared board treatment with a subtle 8dp rise-and-fade entrance
 * (220ms, ease-out, reduce-motion honoured). Transform/opacity only,
 * so list boards stay smooth on the cheapest phones; stagger list
 * items by passing entranceDelay={index * motion.stagger} capped low.
 */
export function Card({ style, entranceDelay = 0, layoutAnimation, ...rest }: Props) {
  return (
    <Animated.View
      {...rest}
      entering={
        entranceDelay === false
          ? undefined
          : FadeInDown.withInitialValues({
              opacity: 0,
              transform: [{ translateY: motion.entranceOffset }],
            })
              .duration(motion.base)
              .delay(Math.min(entranceDelay, 175))
              .reduceMotion(ReduceMotion.System)
      }
      layout={
        layoutAnimation
          ? LinearTransition.duration(motion.base).reduceMotion(ReduceMotion.System)
          : undefined
      }
      style={[card, style]}
    />
  );
}
