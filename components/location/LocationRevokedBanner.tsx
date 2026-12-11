import { useEffect, useState } from "react";
import { AppState, Text, View } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuthStore } from "@/store/authStore";
import {
  getLocationPermState,
  openAppLocationSettings,
  wasLocationFlowCompleted,
} from "@/services/locationPermissions";
import { resumeTelemetryIfPossible, stopTelemetry } from "@/services/telemetryService";
import { colors, layout, radius, space, tapMin, type } from "@/constants/theme";

/**
 * Shows when a technician previously finished permission flow but OS revoked location.
 */
export function LocationRevokedBanner() {
  const { employee, isAuthenticated, isTechnician } = useAuthStore();
  const insets = useSafeAreaInsets();
  const [revoked, setRevoked] = useState(false);

  async function check() {
    if (!isAuthenticated || !isTechnician() || !employee?.id) {
      setRevoked(false);
      return;
    }
    const flowDone = await wasLocationFlowCompleted(employee.id);
    const perms = await getLocationPermState();
    if (flowDone && !perms.trackingReady) {
      setRevoked(true);
      stopTelemetry();
      return;
    }
    setRevoked(false);
    if (perms.trackingReady) void resumeTelemetryIfPossible(employee.id);
  }

  useEffect(() => {
    void check();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void check();
    });
    return () => sub.remove();
  }, [isAuthenticated, employee?.id]);

  if (!revoked) return null;

  return (
    <View
      style={{
        position: "absolute",
        left: layout.screen,
        right: layout.screen,
        // Float 16px above the tab bar. The tab bar is now 62 +
        // max(insets.bottom, 10) tall, so this offset tracks it instead of
        // the old fixed 88 (= old 72px bar + 16), which inset phones would
        // have overlapped once the bar grew.
        bottom: 78 + Math.max(insets.bottom, 10),
        zIndex: 50,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.warning,
        borderRadius: radius.lg,
        padding: layout.rowPadding,
      }}
    >
      <Text style={{ color: colors.warning, ...type.heading }}>
        Location tracking off
      </Text>
      <Text style={{ color: colors.textMuted, marginTop: space.sm, ...type.bodySmall }}>
        Attendance geofencing and live dispatch need background location. Re-enable “Allow all the
        time” in Settings.
      </Text>
      <PressableScale
        onPress={openAppLocationSettings}
        style={{
          marginTop: space.md,
          alignSelf: "flex-start",
          minHeight: tapMin,
          justifyContent: "center",
          backgroundColor: colors.primary,
          paddingHorizontal: space.lg,
          paddingVertical: space.sm,
          borderRadius: radius.md,
        }}
      >
        <Text style={{ color: "#fff", fontWeight: "700", fontSize: 14 }}>Open settings</Text>
      </PressableScale>
    </View>
  );
}
