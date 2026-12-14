import { Text, View } from "react-native";
import { Card } from "@/components/ui/Card";
import { colors, GEOFENCE_RADIUS_M, space, type, layout } from "@/constants/theme";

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
    distanceM == null ? colors.textMuted : within ? colors.success : colors.high;

  return (
    <Card style={{ marginBottom: layout.stack }}>
      <Text style={{ color: colors.textDim, ...type.caption }}>Your site</Text>
      <Text style={{ color: colors.text, fontWeight: "800", fontSize: 18, marginTop: space.xs }}>
        {label}
      </Text>
      <Text
        style={{
          color: statusColor,
          marginTop: space.md,
          fontWeight: "800",
          fontSize: 17,
        }}
      >
        {statusLabel}
      </Text>
      <Text style={{ color: colors.textMuted, marginTop: space.xs, ...type.subtitle }}>
        {distanceM == null
          ? state === "no-zones"
            ? "You can still check in below. If the app asks for location, use your work password."
            : state === "unavailable"
              ? "Turn on GPS and wait a few seconds, or tap Check In and use your work password."
              : "Turn on GPS if this stays blank."
          : within
            ? `${Math.round(distanceM)}m from the check-in zone — you’re good.`
            : `${Math.round(distanceM)}m from ${label} (need to be within ${radiusM}m).`}
      </Text>
      <View
        style={{
          marginTop: space.md,
          height: 8,
          borderRadius: 999,
          backgroundColor: colors.surfaceElevated,
          overflow: "hidden",
        }}
      >
        <View
          style={{
            width:
              distanceM == null
                ? "0%"
                : `${Math.max(
                    8,
                    Math.min(100, 100 - (distanceM / (radiusM * 2)) * 100)
                  )}%`,
            height: "100%",
            backgroundColor: within ? colors.primary : colors.high,
          }}
        />
      </View>
    </Card>
  );
}
