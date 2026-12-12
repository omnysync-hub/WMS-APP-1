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
          width: 104,
          height: 104,
          borderTopLeftRadius: 52,
          borderTopRightRadius: 52,
          borderBottomRightRadius: 52,
          borderBottomLeftRadius: 18,
          shadowColor: colors.primary,
          shadowOpacity: 0.5,
          shadowRadius: 22,
          shadowOffset: { width: 0, height: 8 },
          elevation: 8,
          borderWidth: 1,
          borderColor: "rgba(140,255,205,0.35)",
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
