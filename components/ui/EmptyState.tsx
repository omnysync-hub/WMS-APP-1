import type { ReactNode } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInDown, ReduceMotion } from "react-native-reanimated";
import { Inbox } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { colors, icon, layout, motion, space, type } from "@/constants/theme";

type Props = {
  title: string;
  message: string;
  icon?: ReactNode;
  actionTitle?: string;
  onAction?: () => void;
};

/**
 * Designed empty state: icon in a quiet disc, plain heading, one line
 * of guidance, and at most one clear next action. Never a bare line of
 * grey text that looks like the screen failed to load.
 */
export function EmptyState({ title, message, icon: emptyIcon, actionTitle, onAction }: Props) {
  return (
    <Animated.View
      entering={FadeInDown.withInitialValues({
        opacity: 0,
        transform: [{ translateY: motion.entranceOffset }],
      })
.duration(motion.duration.medium2)
        .reduceMotion(ReduceMotion.System)}
      style={{
        marginTop: space.xxl,
        paddingHorizontal: layout.screen,
        paddingVertical: space.xl,
        alignItems: "center",
      }}
    >
      {/* Layered disc: quiet outer ring + raised inner disc with a lit
          top edge — a designed moment, not a bare icon. */}
      <View
        style={{
          width: 88,
          height: 88,
          borderTopLeftRadius: 44,
          borderTopRightRadius: 44,
          borderBottomRightRadius: 44,
          borderBottomLeftRadius: 16,
          backgroundColor: colors.primaryContainer,
          alignItems: "center",
          justifyContent: "center",
          marginBottom: space.lg,
        }}
      >
        <View
          style={{
            width: 64,
            height: 64,
            borderTopLeftRadius: 32,
            borderTopRightRadius: 32,
            borderBottomRightRadius: 32,
            borderBottomLeftRadius: 12,
            backgroundColor: colors.surfaceContainerHigh,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {emptyIcon ?? <Inbox size={icon.empty} color={colors.onPrimaryContainer} strokeWidth={1.8} />}
        </View>
      </View>
      <Text style={{ color: colors.text, textAlign: "center", ...type.title }}>{title}</Text>
      <Text
        style={{
          color: colors.textMuted,
          marginTop: space.sm,
          textAlign: "center",
          maxWidth: 340,
          ...type.subtitle,
        }}
      >
        {message}
      </Text>
      {actionTitle && onAction ? (
        <Button
          title={actionTitle}
          onPress={onAction}
          size="lg"
          style={{ marginTop: space.xl, alignSelf: "stretch" }}
        />
      ) : null}
    </Animated.View>
  );
}
