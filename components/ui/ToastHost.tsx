import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, FadeOutUp, ReduceMotion } from "react-native-reanimated";
import { CheckCircle2, AlertCircle, Info } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useToastStore } from "@/store/toastStore";
import { colors, layout, space } from "@/constants/theme";
import { haptic } from "@/lib/haptics";

/** Sonner-style toast (Reusables language): floating obsidian card,
 *  lit emerald hairline + accent bar, spring drop-in, icon + words. */
export function ToastHost() {
  const { visible, message, tone } = useToastStore();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!visible) return;
    if (tone === "success") void haptic.success();
    else if (tone === "error") void haptic.error();
    else void haptic.tap();
  }, [visible, tone]);
  const Icon = tone === "success" ? CheckCircle2 : tone === "error" ? AlertCircle : Info;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: 9999 }]}>
      {visible && message ? (
        <Animated.View
          entering={FadeInDown.springify().damping(17).stiffness(240).reduceMotion(ReduceMotion.System)}
          exiting={FadeOutUp.duration(180).reduceMotion(ReduceMotion.System)}
          accessibilityLiveRegion="polite"
          className="absolute flex-row items-center gap-3 overflow-hidden rounded-[22px] border border-brand-bright/30 bg-popover px-4 py-3 shadow-2xl shadow-primary/30"
          style={{ top: insets.top + space.md, left: layout.screen, right: layout.screen }}
        >
          <View className={`absolute bottom-0 left-0 top-0 w-1 ${tone === "error" ? "bg-destructive" : "bg-primary"}`} />
          <View className={`h-[38px] w-[38px] items-center justify-center rounded-full ${tone === "error" ? "bg-destructive/20" : "bg-secondary"}`}>
            <Icon size={20} color={tone === "error" ? colors.error : colors.primary} strokeWidth={2.4} />
          </View>
          <Text className="flex-1 text-[15px] font-extrabold leading-[21px] text-foreground">{message}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}
