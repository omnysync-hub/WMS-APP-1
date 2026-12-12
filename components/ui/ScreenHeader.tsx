import type { ReactNode } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInDown, ReduceMotion } from "react-native-reanimated";
import { BrandBackdrop } from "@/components/ui/BrandBackdrop";
import { colors, layout, radius, space, type } from "@/constants/theme";

type Props = { title: string; subtitle?: string; right?: ReactNode };

/** Hero header (Variant B): beam + dot-grid emerald panel,
 *  asymmetric cut corner, premium display type, lime spark — same
 *  words, same place on every screen. */
export function ScreenHeader({ title, subtitle, right }: Props) {
  return (
    <Animated.View
      entering={FadeInDown.springify().damping(20).stiffness(200).reduceMotion(ReduceMotion.System)}
      className="mb-6 flex-row items-start justify-between gap-3 overflow-hidden border border-brand-bright/25 bg-card p-5 shadow-xl shadow-primary/25"
      style={{ borderTopLeftRadius: 30, borderTopRightRadius: 30, borderBottomRightRadius: 30, borderBottomLeftRadius: 12, marginBottom: layout.headerGap }}
    >
      <BrandBackdrop height={220} />
      <View className="flex-1">
        <View className="mb-3 flex-row items-center gap-1.5">
          <View style={{ width: 52, height: 8, borderTopLeftRadius: radius.full, borderBottomLeftRadius: radius.full, borderTopRightRadius: 2, borderBottomRightRadius: 2, backgroundColor: colors.primary }} />
          <View className="h-2 w-2 rounded-full bg-accent" />
          <View className="h-1 w-1 rounded-full bg-foreground" />
        </View>
        <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, ...type.hero }}>{title}</Text>
        {!!subtitle && <Text style={{ color: colors.textMuted, marginTop: space.sm, ...type.subtitle }}>{subtitle}</Text>}
      </View>
      {right ? <View className="min-h-[48px] justify-center">{right}</View> : null}
    </Animated.View>
  );
}
