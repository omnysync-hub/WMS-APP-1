import { Text, View } from "react-native";
import { Card } from "@/components/ui/Card";
import { colors, layout, space, type } from "@/constants/theme";
import type { LeaveBalance } from "@/types";

export function LeaveBalanceCard({
  title,
  balance,
}: {
  title: string;
  balance?: LeaveBalance | null;
}) {
  const remaining = balance?.remaining ?? 0;
  const allocated = balance?.allocated ?? 0;
  return (
    <Card style={{ flexGrow: 1, flexBasis: "46%", minWidth: 132, padding: layout.rowPadding }}>
      <Text style={{ color: colors.textMuted, ...type.label, marginBottom: space.sm }}>
        {title}
      </Text>
      <Text style={{ color: colors.text, fontSize: 26, lineHeight: 32, fontWeight: "900", fontVariant: ["tabular-nums"] }}>
        {remaining}
        <Text style={{ color: colors.textDim, fontSize: 14, fontWeight: "500" }}>
          {" "}
          / {allocated}
        </Text>
      </Text>
      <Text style={{ color: colors.textDim, ...type.caption, marginTop: space.xs }}>
        remaining
      </Text>
    </Card>
  );
}
