import { StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { brand } from "@/constants/theme";

/** Branded emerald aurora: gradient wash + glow orbs + lime spark.
 *  Pure SVG (no new native dep), pointer-events none, sits behind
 *  hero surfaces so every screen opens with the same identity moment. */
export function BrandBackdrop({ height = 280 }: { height?: number }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { height, overflow: "hidden" }]}>
      <Svg width="100%" height={height} viewBox="0 0 400 280" preserveAspectRatio="xMidYMin slice">
        <Defs>
          <LinearGradient id="wash" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#0B5C3B" stopOpacity="0.95" />
            <Stop offset="0.55" stopColor="#07301F" stopOpacity="0.75" />
            <Stop offset="1" stopColor="#06120C" stopOpacity="0" />
          </LinearGradient>
          <LinearGradient id="orb" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={brand.gradient[0]} stopOpacity="0.85" />
            <Stop offset="1" stopColor={brand.gradient[2]} stopOpacity="0.05" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="400" height="280" fill="url(#wash)" />
        <Circle cx="352" cy="-30" r="130" fill="url(#orb)" opacity="0.55" />
        <Circle cx="-40" cy="150" r="95" fill="url(#orb)" opacity="0.35" />
        <Circle cx="330" cy="118" r="7" fill={brand.lime} opacity="0.95" />
        <Circle cx="292" cy="84" r="3.5" fill="#EDFFF5" opacity="0.8" />
        <Circle cx="58" cy="52" r="4" fill={brand.lime} opacity="0.7" />
      </Svg>
    </View>
  );
}
