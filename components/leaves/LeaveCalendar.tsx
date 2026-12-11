import { Text, View } from "react-native";
import { CalendarDays } from "lucide-react-native";
import { EmptyState } from "@/components/ui/EmptyState";
import { Card } from "@/components/ui/Card";
import { colors, icon, layout, space, type } from "@/constants/theme";
import { formatPktDate } from "@/lib/pktTime";

/** A holiday's calendar day, rendered in Pakistan time ("28 Nov 2026"). */
function dayLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value.slice(0, 10) : formatPktDate(date);
}

type Holiday = { id: string; name: string; date: string };

export function LeaveCalendar({ holidays }: { holidays: Holiday[] }) {
  const upcoming = [...holidays]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 6);

  if (!upcoming.length) {
    return (
      <EmptyState
        icon={<CalendarDays size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />}
        title="No upcoming holidays"
        message="Company holidays will appear here when the office lists them."
      />
    );
  }

  return (
    <Card>
      <Text style={{ color: colors.text, ...type.heading, marginBottom: space.sm }}>
        Company holidays
      </Text>
      {upcoming.map((h) => (
        <View
          key={h.id}
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            gap: space.md,
            paddingVertical: space.md,
            borderBottomWidth: 1,
            borderBottomColor: colors.divider,
          }}
        >
          <Text style={{ color: colors.textMuted, flex: 1, minWidth: 0, ...type.bodySmall }}>{h.name}</Text>
          <Text style={{ color: colors.focus, ...type.bodySmall, fontWeight: "700", textAlign: "right" }}>
            {dayLabel(h.date)}
          </Text>
        </View>
      ))}
    </Card>
  );
}
