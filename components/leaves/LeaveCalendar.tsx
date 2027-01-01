import { CalendarDays } from "lucide-react-native";
import { EmptyState } from "@/components/ui/EmptyState";
import { Card } from "@/components/ui/Card";
import { ValueRow } from "@/components/ui/Look";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { colors, icon, space } from "@/constants/theme";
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
    <>
      <SectionHeader small title="Company holidays" />
      <Card style={{ paddingVertical: space.xs }}>
        {upcoming.map((h, i) => <ValueRow key={h.id} label={h.name} value={dayLabel(h.date)} divided={i > 0} />)}
      </Card>
    </>
  );
}
