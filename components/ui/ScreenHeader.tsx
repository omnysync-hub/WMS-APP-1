import type { ReactNode } from "react";
import { Text, View } from "react-native";
import Animated, { Easing, FadeInDown, ReduceMotion } from "react-native-reanimated";
import { colors, layout, motion, radius, space, type } from "@/constants/theme";

type Props = {
  title: string;
  subtitle?: string;
  right?: ReactNode;
};

/** Screen title + one plain-language “what to do” line. */
export function ScreenHeader({ title, subtitle, right }: Props) {
  return (
    <Animated.View
      entering={FadeInDown.withInitialValues({
        opacity: 0,
        transform: [{ translateY: motion.entranceOffset }],
      })
        .duration(motion.duration.medium2)
        .easing(Easing.bezier(...motion.easing.emphasizedDecelerate))
        .reduceMotion(ReduceMotion.System)}
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-start",
        marginBottom: layout.headerGap,
        gap: space.md,
      }}
    >
      <View style={{ flex: 1 }}>
        {/* Brand accent bar — every screen heading starts the same way. */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: space.md }}>
          {/* Expressive shape pair: primary pill + tertiary dot. */}
          <View
            style={{
              width: 44,
              height: 8,
              borderTopLeftRadius: radius.full,
              borderBottomLeftRadius: radius.full,
              borderTopRightRadius: 2,
              borderBottomRightRadius: 2,
              backgroundColor: colors.primary,
            }}
          />
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: radius.full,
              backgroundColor: colors.tertiary,
            }}
          />
        </View>
        <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, ...type.hero }}>
          {title}
        </Text>
        {!!subtitle && (
          <Text style={{ color: colors.textMuted, marginTop: space.sm, ...type.subtitle }}>
            {subtitle}
          </Text>
        )}
      </View>
      {right ? <View style={{ minHeight: 48, justifyContent: "center" }}>{right}</View> : null}
    </Animated.View>
  );
}
