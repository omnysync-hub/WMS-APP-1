import { useEffect, type ReactNode } from "react";
import { Text, View } from "react-native";
import Animated, {
  FadeInDown,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { colors, layout, motion, radius, space, type } from "@/constants/theme";

type Props = {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  /** Plain heading on the page background, no banner. */
  clean?: boolean;
};

/** Dot-grid texture, bottom-right — quiet brand pattern, zero assets. */
function DotGrid() {
  const rows = [0, 1, 2, 3];
  const cols = [0, 1, 2, 3, 4, 5];
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", right: 18, bottom: 14, gap: 9, opacity: 0.5 }}
    >
      {rows.map((r) => (
        <View key={r} style={{ flexDirection: "row", gap: 9 }}>
          {cols.map((c) => (
            <View
              key={c}
              style={{
                width: 3,
                height: 3,
                borderRadius: radius.full,
                backgroundColor: "#6EE7B7",
                opacity: 0.25 + ((r + c) % 3) * 0.22,
              }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * Hero banner for every screen — layered emerald aurora, dot texture,
 * mint accent bar, premium type hierarchy. Same words/flows everywhere;
 * only the surface got beautiful (Muhammad, 2026-12-13). Built from
 * plain views (no gradient library) so the OTA fingerprint is unchanged.
 */
export function ScreenHeader(props: Props) {
  return props.clean ? <PlainHeader {...props} /> : <Banner {...props} />;
}

function PlainHeader({ title, subtitle, right }: Props) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md, marginBottom: space.lg + space.xs }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text accessibilityRole="header" maxFontSizeMultiplier={1.25} numberOfLines={2} style={{ color: colors.text, ...type.hero, fontSize: 27, lineHeight: 34, fontWeight: "700" }}>
          {title}
        </Text>
        {subtitle ? <Text style={{ color: colors.textMuted, marginTop: space.xs, fontSize: 15, lineHeight: 22 }}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

function Banner({ title, subtitle, right }: Props) {
  const reduced = useReducedMotion();
  const glow = useSharedValue(0);

  useEffect(() => {
    if (reduced) return;
    glow.value = withRepeat(withTiming(1, { duration: 4200 }), -1, true);
  }, [glow, reduced]);

  const glowStyle = useAnimatedStyle(() => ({
    opacity: 0.5 + glow.value * 0.22,
    transform: [{ scale: 1 + glow.value * 0.06 }],
  }));

  return (
    <Animated.View
      entering={FadeInDown.withInitialValues({
        opacity: 0,
        transform: [{ translateY: motion.entranceOffset }],
      })
        .duration(motion.base)
        .reduceMotion(ReduceMotion.System)}
      style={{
        borderRadius: 28,
        overflow: "hidden",
        borderWidth: 1,
        borderColor: "rgba(110,231,183,0.28)",
        backgroundColor: "#052E22",
        paddingHorizontal: 22,
        paddingVertical: 22,
        marginBottom: layout.headerGap,
        shadowColor: "#0D7A5F",
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.35,
        shadowRadius: 20,
        elevation: 6,
      }}
    >
      {/* Aurora layers */}
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: "absolute",
            width: 300,
            height: 300,
            borderRadius: 150,
            right: -110,
            top: -170,
            backgroundColor: "#0D7A5F",
          },
          glowStyle,
        ]}
      />
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: 210,
          height: 210,
          borderRadius: 105,
          right: -40,
          top: -120,
          backgroundColor: "#10B981",
          opacity: 0.28,
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: 180,
          height: 180,
          borderRadius: 90,
          left: -90,
          bottom: -120,
          backgroundColor: "#065F46",
          opacity: 0.65,
        }}
      />
      {/* Diagonal light band */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: 420,
          height: 90,
          right: -140,
          top: 34,
          backgroundColor: "rgba(110,231,183,0.07)",
          transform: [{ rotate: "-24deg" }],
        }}
      />
      {/* Ring outline, top-right */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: 120,
          height: 120,
          borderRadius: 60,
          right: -34,
          top: -58,
          borderWidth: 1,
          borderColor: "rgba(167,243,208,0.35)",
        }}
      />
      <DotGrid />
      {/* Lime spark */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          right: 118,
          bottom: 26,
          width: 9,
          height: 9,
          borderRadius: radius.full,
          backgroundColor: "#A3E635",
          opacity: 0.9,
        }}
      />
      {/* Lit top edge */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 0,
          height: 1,
          backgroundColor: "rgba(255,255,255,0.22)",
        }}
      />

      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {/* Brand accent bar */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: space.md }}>
            <View
              style={{
                width: 38,
                height: 5,
                borderRadius: radius.full,
                backgroundColor: "#34D399",
              }}
            />
            <View
              style={{
                width: 10,
                height: 5,
                borderRadius: radius.full,
                backgroundColor: "#A3E635",
                opacity: 0.85,
              }}
            />
          </View>
          <Text
            maxFontSizeMultiplier={1.25}
            numberOfLines={2}
            style={{ color: "#FFFFFF", ...type.hero }}
          >
            {title}
          </Text>
          {!!subtitle && (
            <Text
              style={{
                color: "rgba(209,250,229,0.88)",
                marginTop: space.sm,
                maxWidth: 300,
                ...type.subtitle,
              }}
            >
              {subtitle}
            </Text>
          )}
        </View>
        {right ? (
          <View style={{ minHeight: 48, justifyContent: "flex-start" }}>{right}</View>
        ) : null}
      </View>
    </Animated.View>
  );
}
