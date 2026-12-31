import { Text, View } from "react-native";
import { MapPin } from "lucide-react-native";
import { Card } from "@/components/ui/Card";
import { IconTile } from "@/components/ui/Look";
import { colors, GEOFENCE_RADIUS_M, space, layout, icon, radius } from "@/constants/theme";

export function GeofenceMapCard({
  label,
  distanceM,
  radiusM = GEOFENCE_RADIUS_M,
  state = "finding",
}: {
  label: string;
  distanceM: number | null;
  radiusM?: number;
  /**
   * Why distanceM is still null (QA D3 2026-12-14): "finding" is the
   * brief wait for a GPS fix; after the caller's timeout it becomes
   * "unavailable" (a clear end state with the password path, not a
   * spinner forever), and "no-zones" means this account has no site
   * assigned at all, so a distance will never appear.
   */
  state?: "finding" | "unavailable" | "no-zones";
}) {
  const within = distanceM != null && distanceM <= radiusM;
  const statusLabel =
    distanceM != null
      ? within
        ? "At site"
        : "Away from site"
      : state === "no-zones"
        ? "No site assigned"
        : state === "unavailable"
          ? "Location not found yet"
          : "Finding your location…";
  const statusColor =
    distanceM == null ? colors.textMuted : within ? colors.focus : colors.warning;

  return (
    <Card style={{ marginBottom: layout.stack, padding: space.lg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <IconTile><MapPin size={icon.control} color={colors.focus} strokeWidth={icon.stroke} /></IconTile>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text accessibilityLabel={`Your site: ${label}`} style={{ color: colors.text, fontWeight: "700", fontSize: 17, lineHeight: 23 }}>{label}</Text>
          {distanceM == null ? <Text style={{ color: colors.textMuted, marginTop: 2, fontSize: 14, lineHeight: 20, fontWeight: "700" }}>{statusLabel}</Text> : null}
          <Text style={{ color: colors.textMuted, marginTop: 2, fontSize: 14, lineHeight: 20 }}>
            {distanceM == null
          ? state === "no-zones"
            ? "You can still check in below. If the app asks for location, use your work password."
            : state === "unavailable"
              ? "Turn on GPS and wait a few seconds, or tap Check In and use your work password."
              : "Turn on GPS if this stays blank."
          : within
            ? `${Math.round(distanceM)}m from the check-in zone, you’re good.`
            : `${Math.round(distanceM)}m from ${label} (need to be within ${radiusM}m).`}
          </Text>
        </View>
        {distanceM != null ? <View style={{ flexShrink: 0, maxWidth: "36%", paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.full, backgroundColor: within ? colors.primarySoft : colors.warningBg }}>
          <Text maxFontSizeMultiplier={1.25} style={{ color: statusColor, fontWeight: "700", fontSize: 13.5, lineHeight: 18, textAlign: "center" }}>{statusLabel}</Text>
        </View> : null}
      </View>
    </Card>
  );
}
