import { useState } from "react";
import { Text, View } from "react-native";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { colors, icon, radius, space, tapMin } from "@/constants/theme";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/** "2027-01-04" as "4 Jan 2027". Works on the calendar day only, so no time zone can move it. */
export function dayText(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

/** One month of tappable days. Days are "YYYY-MM-DD" keys; days before `min` cannot be chosen. */
export function MonthPick({ from, to, min, onPick }: { from: string; to: string; min: string; onPick: (day: string) => void }) {
  const [shown, setShown] = useState((from || min).slice(0, 7));
  const [year, month] = shown.split("-").map(Number);
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = [...Array<string>(lead).fill(""), ...Array.from({ length: count }, (_, i) => `${shown}-${String(i + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push("");
  const move = (by: number) => setShown(new Date(Date.UTC(year, month - 1 + by, 1)).toISOString().slice(0, 7));
  const canGoBack = shown > min.slice(0, 7);
  const arrow = (by: 1 | -1, enabled: boolean) => (
    <PressableScale accessibilityLabel={by > 0 ? "Next month" : "Previous month"} disabled={!enabled} onPress={() => move(by)} style={{ width: tapMin, height: tapMin, alignItems: "center", justifyContent: "center", opacity: enabled ? 1 : 0.3 }}>
      {by > 0 ? <ChevronRight size={icon.row} color={colors.text} /> : <ChevronLeft size={icon.row} color={colors.text} />}
    </PressableScale>
  );
  return (
    <View style={{ marginTop: space.md, padding: space.sm, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.borderSubtle, backgroundColor: colors.surface }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        {arrow(-1, canGoBack)}
        <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "700" }}>{MONTHS[month - 1]} {year}</Text>
        {arrow(1, true)}
      </View>
      <View style={{ flexDirection: "row" }}>
        {DAYS.map((d) => <Text key={d} style={{ flex: 1, textAlign: "center", color: colors.textDim, fontSize: 13, lineHeight: 20 }}>{d}</Text>)}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={{ flexDirection: "row" }}>
          {cells.slice(w * 7, w * 7 + 7).map((key, i) => {
            if (!key) return <View key={i} style={{ flex: 1 }} />;
            const off = key < min;
            const end = key === from || key === to;
            const inside = !!from && !!to && key > from && key < to;
            return (
              <PressableScale
                key={key}
                accessibilityLabel={dayText(key)}
                accessibilityState={{ selected: end || inside, disabled: off }}
                disabled={off}
                onPress={() => onPick(key)}
                style={{ flex: 1, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, backgroundColor: end ? colors.primary : inside ? colors.primarySoft : "transparent" }}
              >
                <Text maxFontSizeMultiplier={1.2} style={{ color: off ? colors.placeholder : colors.text, fontSize: 15, lineHeight: 20, fontWeight: end ? "700" : "500" }}>{Number(key.slice(8))}</Text>
              </PressableScale>
            );
          })}
        </View>
      ))}
    </View>
  );
}
