import { useEffect, useRef } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { CheckCircle2, AlertCircle, Info } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useToastStore } from "@/store/toastStore";
import { colors, depth, layout, motion, radius, space } from "@/constants/theme";
import { haptic } from "@/lib/haptics";

/**
 * Success/error feedback toast: slides + fades in over 180ms, out over
 * 160ms (ease-in exit), native driver only. Icon + words, never colour
 * alone, and announced to screen readers.
 */
export function ToastHost() {
  const { visible, message, tone } = useToastStore();
  const insets = useSafeAreaInsets();
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(-14)).current;
  const scale = useRef(new Animated.Value(0.98)).current;

  useEffect(() => {
    if (visible) {
      if (tone === "success") void haptic.success();
      else if (tone === "error") void haptic.error();
      else void haptic.tap();
      // Restrained spring entrance (tension 140 / friction 16 ≈ the
      // shared springPop feel): settles fast, never bounces past.
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: motion.fast, useNativeDriver: true }),
        Animated.spring(translateY, { toValue: 0, tension: 140, friction: 16, useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, tension: 140, friction: 16, useNativeDriver: true }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(opacity, { toValue: 0, duration: motion.fast, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: -14, duration: motion.fast, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 0.98, duration: motion.fast, useNativeDriver: true }),
      ]).start();
    }
  }, [visible, tone, opacity, translateY, scale]);

  if (!visible && !message) return null;

  const bg =
    tone === "success"
      ? "#065F46"
      : tone === "error"
        ? "#9F1239"
        : colors.surfaceElevated;
  const Icon =
    tone === "success" ? CheckCircle2 : tone === "error" ? AlertCircle : Info;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: 9999 }]}>
      <Animated.View
        accessibilityLiveRegion="polite"
        style={{
          position: "absolute",
          top: insets.top + space.md,
          left: layout.screen,
          right: layout.screen,
          opacity,
          transform: [{ translateY }, { scale }],
          backgroundColor: bg,
          borderRadius: radius.lg,
          paddingVertical: space.md,
          paddingHorizontal: space.lg,
          flexDirection: "row",
          alignItems: "center",
          gap: space.md,
          borderWidth: 1,
          borderColor: "rgba(255,255,255,0.16)",
          borderTopColor: "rgba(255,255,255,0.28)",
          ...depth.raised,
        }}
      >
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: "rgba(255,255,255,0.14)",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon size={20} color="#fff" strokeWidth={2.4} />
        </View>
        <Text
          maxFontSizeMultiplier={1.3}
          style={{ color: "#fff", fontWeight: "700", fontSize: 15, lineHeight: 21, flex: 1 }}
        >
          {message}
        </Text>
      </Animated.View>
    </View>
  );
}
