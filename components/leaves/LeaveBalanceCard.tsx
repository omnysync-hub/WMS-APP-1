import { Text, View } from "react-native";
import { Ring } from "@/components/ui/Look";
import { colors, space } from "@/constants/theme";
import type { LeaveBalance } from "@/types";

/** One leave type as a ring: how much is left out of the year. Unpaid leave has no limit, so it shows days used. */
export function LeaveBalanceCard({ title, balance, unpaid }: { title: string; balance?: LeaveBalance | null; unpaid?: boolean }) {
  const remaining = balance?.remaining ?? 0;
  const allocated = balance?.allocated ?? 0;
  const used = balance?.used ?? 0;
  const note = unpaid && !allocated ? `${used} used` : `of ${allocated} left`;
  return (
    <View accessible accessibilityLabel={unpaid && !allocated ? `${title}: ${used} days used` : `${title}: ${remaining} of ${allocated} days left`} style={{ flex: 1, alignItems: "center" }}>
      <Ring value={allocated > 0 ? remaining / allocated : 0} color={remaining > 0 ? colors.focus : colors.high} size={62} stroke={6}>
        <Text maxFontSizeMultiplier={1.15} style={{ color: colors.text, fontSize: 20, lineHeight: 26, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{unpaid && !allocated ? used : remaining}</Text>
      </Ring>
      <Text maxFontSizeMultiplier={1.2} style={{ color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: "600", marginTop: space.sm }}>{title}</Text>
      <Text maxFontSizeMultiplier={1.2} style={{ color: colors.textMuted, fontSize: 13, lineHeight: 18 }}>{note}</Text>
    </View>
  );
}
