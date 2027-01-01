import { Linking, Text, View } from "react-native";
import { Mail, MapPin, Phone, Users } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { colors, space, icon, layout } from "@/constants/theme";
import { parseJobRemarks } from "@/lib/jobLineFormat";
import { haptic } from "@/lib/haptics";
import type { Job } from "@/types";

/** Where, who and what was asked for. The customer's name is the page title. */
export function JobOverviewCard({ job, showTeam }: { job: Job; showTeam?: boolean }) {
  const phone = job.customerPhone ?? job.customer?.phone ?? null;
  const email = job.customer?.email ?? null;
  const address = job.address ?? job.customer?.addressText ?? job.customer?.address ?? null;
  const lat = job.lat ?? job.customer?.lat ?? null;
  const lng = job.lng ?? job.customer?.lng ?? null;
  const remarkRows = parseJobRemarks(job.remarks || job.notes || null);
  const team = showTeam ? (job.assignments ?? []) : [];

  const line = (Icon: typeof Phone, text: string, key: string) => (
    <View key={key} style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}>
      <Icon size={icon.inline} strokeWidth={icon.stroke} color={colors.textDim} style={{ marginTop: 3 }} />
      <Text style={{ color: colors.text, flex: 1, minWidth: 0, fontSize: 16, lineHeight: 23 }}>{text}</Text>
    </View>
  );

  return (
    <Card style={{ padding: layout.rowPadding, gap: space.sm }}>
      {address ? line(MapPin, address, "address") : null}
      {phone ? line(Phone, phone, "phone") : null}
      {email ? line(Mail, email, "email") : null}
      {team.map((a) => line(Users, [(a.technician && a.technician.name) || a.technicianId, a.role === "primary" ? "lead" : "assistant", a.status].filter(Boolean).join(", "), a.id))}

      {phone || address ? (
        <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.sm }}>
          {phone ? (
            <View style={{ flex: 1 }}>
              <Button title="Call" accessibilityLabel={`Call ${phone}`} variant="secondary" size="md" icon={<Phone size={icon.inline} strokeWidth={icon.stroke} color={colors.text} />} onPress={() => void Linking.openURL(`tel:${phone}`)} />
            </View>
          ) : null}
          {address ? (
            <View style={{ flex: 1 }}>
              <Button
                title="Map"
                accessibilityLabel="Open the address in maps"
                variant="secondary"
                size="md"
                icon={<MapPin size={icon.inline} strokeWidth={icon.stroke} color={colors.text} />}
                onPress={() => {
                  void haptic.tap();
                  const url =
                    lat != null && lng != null
                      ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
                      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
                  void Linking.openURL(url);
                }}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {remarkRows.length > 0 ? (
        <View style={{ gap: space.sm, borderTopWidth: 1, borderTopColor: colors.divider, marginTop: space.sm, paddingTop: space.md }}>
          {remarkRows.map((r) => (
            <View key={`${r.label}-${r.value}`}>
              <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 18 }}>{r.label}</Text>
              <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21 }}>{r.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}
