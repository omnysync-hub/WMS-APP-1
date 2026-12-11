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
        .duration(motion.base)
        .reduceMotion(ReduceMotion.System)}
      style={{
        marginTop: space.xxl,
        paddingHorizontal: layout.screen,
        paddingVertical: space.xl,
        alignItems: "center",
      }}
    >
      <View
        style={{
          width: 72,
          height: 72,
          borderRadius: 36,
          backgroundColor: colors.surfaceElevated,
          borderWidth: 1,
          borderColor: colors.divider,
          alignItems: "center",
          justifyContent: "center",
          marginBottom: space.lg,
        }}
      >
        {emptyIcon ?? <Inbox size={icon.empty} color={colors.textMuted} strokeWidth={1.8} />}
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
