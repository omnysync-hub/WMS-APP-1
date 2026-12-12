import { Text, View, type DimensionValue, type ViewStyle } from "react-native";
import { Skeleton } from "@/components/ui/reusables/skeleton";
import { card, colors, layout, space, type } from "@/constants/theme";

/** One shimmering placeholder block (Reusables Skeleton). */
export function SkeletonBlock({ width = "100%", height = 16, style }: {
  width?: DimensionValue; height?: number; style?: ViewStyle;
}) {
  return <Skeleton style={[{ width, height }, style]} />;
}

/**
 * Loading state shaped like the content that is coming (boards with
 * a title line and two detail lines), so the screen never looks
 * dead or jumps when data lands.
 */
export function LoadingCards({ label = "Loading…", count = 3 }: { label?: string; count?: number }) {
  return (
    <View accessibilityLabel={label} accessibilityState={{ busy: true }} style={{ gap: layout.stack }}>
      <Text style={{ color: colors.textMuted, ...type.bodySmall }}>{label}</Text>
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={[card, { gap: space.md }]}>
          <SkeletonBlock width="46%" height={20} />
          <SkeletonBlock width="82%" height={15} />
          <SkeletonBlock width="64%" height={15} />
        </View>
      ))}
    </View>
  );
}
