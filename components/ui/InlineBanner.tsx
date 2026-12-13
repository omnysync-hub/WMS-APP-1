import { Text, View } from "react-native";
import Animated, { FadeInDown, ReduceMotion } from "react-native-reanimated";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react-native";
import { colors, icon, layout, motion, radius, space, type } from "@/constants/theme";

type Tone = "success" | "warn" | "error" | "info";

type Props = {
  title: string;
  detail?: string;
  tone?: Tone;
};

const TONE: Record<Tone, { bg: string; border: string; title: string }> = {
  success: { bg: colors.successBg, border: colors.success, title: colors.success },
  warn: { bg: colors.warningBg, border: colors.warning, title: colors.warning },
  error: { bg: colors.dangerBg, border: colors.danger, title: colors.danger },
  info: { bg: colors.infoBg, border: colors.border, title: colors.text },
};

const ICONS = {
  success: CheckCircle2,
  warn: AlertTriangle,
  error: AlertCircle,
  info: Info,
} as const;

/**
 * Plain-English status strip. Tone is never colour-only: each tone has
 * its own icon, the title states what happened, and the detail says
 * what to do next. Announces itself politely to screen readers.
 */
export function InlineBanner({ title, detail, tone = "info" }: Props) {
  const t = TONE[tone];
  const ToneIcon = ICONS[tone];
  return (
    <Animated.View
      entering={FadeInDown.withInitialValues({
        opacity: 0,
        transform: [{ translateY: motion.entranceOffset }],
      })
        .duration(motion.base)
        .reduceMotion(ReduceMotion.System)}
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: t.bg,
        borderColor: `${t.border}66`,
        borderWidth: 1,
        borderRadius: 20,
        overflow: "hidden",
        padding: layout.rowPadding,
        marginBottom: layout.stack,
        flexDirection: "row",
        gap: space.md,
        alignItems: "center",
      }}
    >
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: 130,
          height: 130,
          borderRadius: 65,
          right: -55,
          top: -75,
          backgroundColor: t.border,
          opacity: 0.14,
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 0,
          top: 14,
          bottom: 14,
          width: 4,
          borderRadius: radius.full,
          backgroundColor: t.border,
        }}
      />
      <View
        style={{
          width: 38,
          height: 38,
          borderRadius: 19,
          backgroundColor: `${t.border}1F`,
          borderWidth: 1,
          borderColor: `${t.border}40`,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <ToneIcon size={icon.control} color={t.title} strokeWidth={icon.stroke} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.title, fontWeight: "800", fontSize: 16, lineHeight: 22, letterSpacing: -0.1 }}>
          {title}
        </Text>
        {!!detail && (
          <Text style={{ color: colors.textMuted, marginTop: space.xs, ...type.bodySmall }}>
            {detail}
          </Text>
        )}
      </View>
    </Animated.View>
  );
}
