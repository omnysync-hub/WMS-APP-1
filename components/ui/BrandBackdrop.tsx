import { StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Polygon, Rect, Stop } from "react-native-svg";
import { brand } from "@/constants/theme";

/** Variant B identity backdrop: obsidian emerald wash, diagonal
 *  light beam, dot-grid constellation and a lime spark — the
 *  shadcn-grid-meets-brand moment behind hero surfaces. Pure SVG,
 *  pointer-events none. */
export function BrandBackdrop({ height = 280 }: { height?: number }) {
  const dots = [];
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 10; col++) {
      dots.push(
        <Circle key={`${row}-${col}`} cx={216 + col * 20} cy={26 + row * 20} r={1.6}
          fill="#2EE6A8" opacity={0.28 - row * 0.03} />,
      );
    }
  }
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { height, overflow: "hidden" }]}>
      <Svg width="100%" height={height} viewBox="0 0 400 280" preserveAspectRatio="xMidYMin slice">
        <Defs>
          <LinearGradient id="wash" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#0B5C3B" stopOpacity="0.95" />
            <Stop offset="0.55" stopColor="#06231A" stopOpacity="0.8" />
            <Stop offset="1" stopColor="#050A08" stopOpacity="0" />
          </LinearGradient>
          <LinearGradient id="beam" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#2EE6A8" stopOpacity="0" />
            <Stop offset="0.5" stopColor="#2EE6A8" stopOpacity="0.35" />
            <Stop offset="1" stopColor="#C6F16D" stopOpacity="0" />
          </LinearGradient>
          <LinearGradient id="orb" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={brand.gradient[0]} stopOpacity="0.8" />
            <Stop offset="1" stopColor={brand.gradient[2]} stopOpacity="0.05" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="400" height="280" fill="url(#wash)" />
        <Polygon points="-40,280 240,-40 330,-40 50,280" fill="url(#beam)" opacity="0.5" />
        <Circle cx="356" cy="-36" r="120" fill="url(#orb)" opacity="0.5" />
        <Circle cx="356" cy="-36" r="86" fill="none" stroke="#2EE6A8" strokeOpacity="0.35" strokeWidth="1" />
        <Circle cx="-46" cy="158" r="88" fill="url(#orb)" opacity="0.3" />
        {dots}
        <Circle cx="330" cy="118" r="7" fill={brand.lime} opacity="0.95" />
        <Circle cx="58" cy="52" r="4" fill={brand.lime} opacity="0.7" />
      </Svg>
    </View>
  );
}
