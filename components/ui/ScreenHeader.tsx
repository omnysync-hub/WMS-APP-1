import type { ReactNode } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInDown, ReduceMotion } from "react-native-reanimated";
import { BrandBackdrop } from "@/components/ui/BrandBackdrop";
import { brand, colors, layout, radius, space, type } from "@/constants/theme";

type Props = { title: string; subtitle?: string; right?: ReactNode };

/** Hero header: emerald aurora panel, asymmetric corners, premium
 *  display type, lime spark — same words, same place on every screen. */
export function ScreenHeader({ title, subtitle, right }: Props) {
  return (
    <Animated.View
      entering={FadeInDown.springify().damping(20).stiffness(200).reduceMotion(ReduceMotion.System)}
      style={{
        marginBottom: layout.headerGap,
        borderTopLeftRadius: 30, borderTopRightRadius: 30, borderBottomRightRadius: 30, borderBottomLeftRadius: 12,
        overflow: "hidden",
        borderWidth: 1, borderColor: brand.glassBorder,
        backgroundColor: colors.surfaceContainerLow,
        padding: 20,
        flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: space.md,
        shadowColor: brand.gradient[1], shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 6,
      }}
    >
      <BrandBackdrop height={220} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: space.md }}>
          <View style={{ width: 52, height: 8, borderTopLeftRadius: radius.full, borderBottomLeftRadius: radius.full, borderTopRightRadius: 2, borderBottomRightRadius: 2, backgroundColor: colors.primary }} />
          <View style={{ width: 8, height: 8, borderRadius: radius.full, backgroundColor: brand.lime }} />
          <View style={{ width: 4, height: 4, borderRadius: radius.full, backgroundColor: colors.text }} />
        </View>
        <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, ...type.hero }}>{title}</Text>
        {!!subtitle && <Text style={{ color: colors.textMuted, marginTop: space.sm, ...type.subtitle }}>{subtitle}</Text>}
      </View>
      {right ? <View style={{ minHeight: 48, justifyContent: "center" }}>{right}</View> : null}
    </Animated.View>
  );
}
