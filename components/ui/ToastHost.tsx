import { useEffect } from "react";
import { StyleSheet } from "react-native";
import { CheckCircle2, AlertCircle, Info } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AnimatePresence, Text as TamaguiText, XStack, YStack } from "tamagui";
import { useToastStore } from "@/store/toastStore";
import { brand, colors, layout, space } from "@/constants/theme";
import { haptic } from "@/lib/haptics";

/** Toast on Tamagui AnimatePresence + spring animation driver:
 *  glass emerald pill drops in with a bounce, icon + words. */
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
    <YStack pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: 9999 }]}>
      <AnimatePresence>
        {visible && message ? (
          <XStack
            key="toast"
            transition="bouncy"
            opacity="1 enter:0 exit:0" y="0 enter:-24 exit:-16" scale="1 enter:0.94 exit:0.96"
            accessibilityLiveRegion="polite"
            position="absolute"
            t={insets.top + space.md}
            l={layout.screen} r={layout.screen}
            bg={colors.inverseSurface}
            rounded={22}
            py={space.md} px={space.lg}
            items="center" gap={space.md}
            shadowColor={brand.gradient[0]} shadowOpacity={0.4} shadowRadius={16} shadowOffset={{ width: 0, height: 6 }}
                      >
            <YStack width={38} height={38} rounded={19} bg={tone === "error" ? colors.errorContainer : colors.primaryContainer} items="center" justify="center">
              <Icon size={20} color={tone === "error" ? colors.onErrorContainer : colors.onPrimaryContainer} strokeWidth={2.4} />
            </YStack>
            <TamaguiText flex={1} color={colors.inverseOnSurface} fontWeight="800" fontSize={15} lineHeight={21}>{message}</TamaguiText>
          </XStack>
        ) : null}
      </AnimatePresence>
    </YStack>
  );
}
