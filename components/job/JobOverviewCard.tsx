import { Linking, Text, View } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { MapPin, Phone, Wrench } from "lucide-react-native";
import { Card } from "@/components/ui/Card";
import { colors, space, icon, layout, radius, type } from "@/constants/theme";
import { humanizeLabel, parseJobRemarks } from "@/lib/jobLineFormat";
import { haptic } from "@/lib/haptics";
import type { Job } from "@/types";

function Field({ label, value }: { label: string; value?: string | null }) {
  if (!value?.trim()) return null;
  return (
    <View style={{ gap: 2 }}>
      <Text
        style={{
          color: colors.textDim,
          fontSize: 12.5, lineHeight: 17,
          fontWeight: "800",
          letterSpacing: 0.5,
        }}
      >
        {label}
      </Text>
      <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: "600" }}>
        {value.trim()}
      </Text>
    </View>
  );
}

/** Customer + core job details — clean, technician-friendly. */
export function JobOverviewCard({ job }: { job: Job }) {
  const customer = job.customerName ?? job.customer?.name ?? "Customer";
  const phone = job.customerPhone ?? job.customer?.phone ?? null;
  const email = job.customer?.email ?? null;
  const address =
    job.address ?? job.customer?.addressText ?? job.customer?.address ?? null;
  const lat = job.lat ?? job.customer?.lat ?? null;
  const lng = job.lng ?? job.customer?.lng ?? null;
  const type = humanizeLabel(job.jobType) || null;
  const remarkRows = parseJobRemarks(job.remarks || job.notes || null);

  return (
    <Card style={{ marginBottom: layout.stack, gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: radius.md,
            flexShrink: 0,
            backgroundColor: colors.surfaceElevated,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Wrench size={icon.row} strokeWidth={icon.stroke} color={colors.focus} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: colors.text, fontSize: 17, lineHeight: 23, fontWeight: "800" }}>{customer}</Text>
          {type ? (
            <Text style={{ color: colors.focus, fontSize: 14, lineHeight: 20, fontWeight: "700", marginTop: 2 }}>
              {type}
            </Text>
          ) : null}
        </View>
      </View>

      {phone ? (
        <PressableScale
          onPress={() => {
            void haptic.press();
            void Linking.openURL(`tel:${phone}`);
          }}
          style={{ flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 48 }}
        >
          <Phone size={icon.control} strokeWidth={icon.stroke} color={colors.textDim} />
          <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: "700", flex: 1 }}>{phone}</Text>
        </PressableScale>
      ) : null}

      {!!address && (
        <PressableScale
          onPress={() => {
            void haptic.tap();
            const url =
              lat != null && lng != null
                ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
                : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
            void Linking.openURL(url);
          }}
          style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start", minHeight: 48, paddingVertical: space.sm }}
        >
          <MapPin size={icon.control} strokeWidth={icon.stroke} color={colors.textDim} style={{ marginTop: 2 }} />
          <Text style={{ color: colors.textMuted, flex: 1, lineHeight: 20 }}>{address}</Text>
        </PressableScale>
      )}

      <View style={{ gap: space.md, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: space.md }}>
        <Field label="JOB TYPE" value={type} />

        {remarkRows.length > 0 ? (
          <View style={{ gap: space.sm }}>
            <Text
              style={{
                color: colors.textDim,
                fontSize: 12.5, lineHeight: 17,
                fontWeight: "800",
                letterSpacing: 0.5,
              }}
            >
              JOB DETAILS
            </Text>
            {remarkRows.map((r) => (
              <View key={`${r.label}-${r.value}`} style={{ gap: 2 }}>
                <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: "700" }}>
                  {r.label}
                </Text>
                <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: "600" }}>
                  {r.value}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {email ? <Field label="EMAIL" value={email} /> : null}
      </View>
    </Card>
  );
}
