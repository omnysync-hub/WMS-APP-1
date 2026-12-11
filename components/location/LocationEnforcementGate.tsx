import { useEffect, useRef, useState, useCallback } from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Image,
  Modal,
  Platform,
  ScrollView,
  Text,
  View,
} from "react-native";
import { MapPin, RefreshCw, Settings, ShieldAlert, CheckCircle2, AlertTriangle } from "lucide-react-native";
import { useAuthStore } from "@/store/authStore";
import {
  backgroundPermissionNeedsSettings,
  checkLocationEnforcement,
  enableDeviceLocationProvider,
  openAppLocationSettings,
  requestBackgroundLocationPermission,
  requestForegroundLocationPermission,
  type LocationEnforcementState,
} from "@/services/locationPermissions";
import { resumeTelemetryIfPossible } from "@/services/telemetryService";
import { colors, radius, space, tapMin, icon, layout } from "@/constants/theme";
import { haptic } from "@/lib/haptics";
import { Button } from "@/components/ui/Button";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function LocationEnforcementGate() {
  const insets = useSafeAreaInsets();
  // Audit P7: selectors — the gate used to subscribe to the WHOLE auth
  // store, re-rendering on every unrelated auth state change.
  const employee = useAuthStore((s) => s.employee);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [state, setState] = useState<LocationEnforcementState>({
    servicesEnabled: true,
    foregroundGranted: true,
    backgroundGranted: true,
    permissionGranted: true,
    canAskAgain: true,
    foregroundCanAskAgain: true,
    backgroundCanAskAgain: true,
    isReady: true,
  });
  const [checking, setChecking] = useState(false);
  const [initialChecked, setInitialChecked] = useState(false);
  // Audit P7: telemetry only needs resuming on the not-ready → ready
  // TRANSITION. The 2.5s heartbeat used to call resumeTelemetryIfPossible
  // on every tick while ready — a permission check plus a SecureStore
  // read every 2.5s, forever, for no benefit.
  const wasReadyRef = useRef(false);

  const verify = useCallback(async () => {
    if (!isAuthenticated || !employee?.id) {
      wasReadyRef.current = false;
      setState((prev) => (prev.isReady ? prev : { ...prev, isReady: true }));
      return;
    }
    setChecking(true);
    try {
      const res = await checkLocationEnforcement();
      // Hardening A11/B20: skip the state write when nothing changed —
      // the heartbeat used to setState a fresh object every tick, which
      // re-rendered the gate subtree (and, via effect deps, tore down and
      // recreated the interval + BackHandler subscription) all session.
      setState((prev) =>
        prev.servicesEnabled === res.servicesEnabled &&
        prev.foregroundGranted === res.foregroundGranted &&
        prev.backgroundGranted === res.backgroundGranted &&
        prev.permissionGranted === res.permissionGranted &&
        prev.canAskAgain === res.canAskAgain &&
        prev.foregroundCanAskAgain === res.foregroundCanAskAgain &&
        prev.backgroundCanAskAgain === res.backgroundCanAskAgain &&
        prev.isReady === res.isReady
          ? prev
          : res
      );
      if (res.isReady && !wasReadyRef.current) {
        void resumeTelemetryIfPossible(employee.id);
      }
      wasReadyRef.current = res.isReady;
    } catch {
      // checkLocationEnforcement is guarded internally; if a native
      // permission call still throws on an OEM build, keep the last
      // known state instead of surfacing an unhandled rejection.
    } finally {
      setChecking(false);
      setInitialChecked(true);
    }
  }, [isAuthenticated, employee?.id]);

  // A different employee signing in must re-run the resume check even if
  // the gate never left the ready state for the previous session.
  useEffect(() => {
    wasReadyRef.current = false;
  }, [employee?.id]);

  useEffect(() => {
    if (!isAuthenticated) return;

    void verify();

    // Re-check whenever user returns from Settings, notification shade, or other apps
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        void verify();
      }
    });

    // Continuous heartbeat verification: catches when GPS is switched OFF
    // from quick settings. Hardening A11/B20: the cadence follows the
    // gate state — while BLOCKING, 2.5s keeps the unlock feeling instant;
    // while READY (the whole shift, modal hidden), 30s is plenty to catch
    // a mid-shift GPS/permission change, and the old flat 2.5s meant
    // ~1,150 native permission calls + state writes per hour for nothing.
    const timer = setInterval(() => {
      void verify();
    }, state.isReady ? 30_000 : 2500);

    // Prevent hardware back button from closing gate when location is off
    const backSub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!state.isReady) {
        return true; // absorb back button
      }
      return false;
    });

    return () => {
      sub.remove();
      clearInterval(timer);
      backSub.remove();
    };
  }, [isAuthenticated, state.isReady, verify]);

  if (!isAuthenticated || !employee || !initialChecked || state.isReady) {
    return null;
  }

  const handleEnableGps = async () => {
    void haptic.press();
    // Hardening A8: these handlers are passed straight to onPress — a
    // native rejection would escape as an unhandled rejection. Guard all.
    try {
      await enableDeviceLocationProvider();
    } catch {
      /* the verify passes below surface the real state */
    }
    // Fast verification sequence as soon as OS location starts up
    setTimeout(() => void verify(), 400);
    setTimeout(() => void verify(), 1200);
    setTimeout(() => void verify(), 2500);
  };

  // Two-step permission flow. Step 1 (foreground, "While using the app") is
  // granted from the normal runtime dialog. Step 2 (background, "Allow all
  // the time") can NEVER be granted from that dialog on Android 11+ — the
  // dialog only re-offers "While using the app" — so on Android 11+ the
  // button must deep-link to the app's system Settings page instead. On
  // Android 10 the dialog can still grant it, and on iOS
  // requestBackgroundPermissionsAsync() shows the "Always" upgrade prompt;
  // both use the dialog unless the OS says the prompt can't be shown again,
  // in which case Settings is the only path there too.
  const needsBackgroundStep = state.foregroundGranted && !state.backgroundGranted;
  const backgroundViaSettings =
    needsBackgroundStep &&
    (backgroundPermissionNeedsSettings() || !state.backgroundCanAskAgain);
  const foregroundViaSettings = !state.foregroundGranted && !state.foregroundCanAskAgain;
  const settingsStep = backgroundViaSettings || foregroundViaSettings;

  const handleGrantPermission = async () => {
    void haptic.press();
    try {
      if (!state.foregroundGranted) {
        // Step 1: foreground permission.
        if (state.foregroundCanAskAgain) {
          await requestForegroundLocationPermission();
          void verify();
        } else {
          openAppLocationSettings();
        }
        return;
      }
      // Step 2: foreground granted, background ("All the time") missing.
      if (backgroundViaSettings) {
        openAppLocationSettings();
      } else {
        await requestBackgroundLocationPermission();
        void verify();
      }
    } catch {
      // Permission APIs can reject on OEM builds — re-verify so the gate
      // shows the true state instead of the tap doing nothing.
      void verify();
    }
  };

  return (
    <Modal
      visible={!state.isReady}
      animationType="fade"
      transparent={false}
      statusBarTranslucent
      onRequestClose={() => {
        // Enforce gate: cannot be dismissed via back button or gesture
      }}
    >
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            paddingHorizontal: layout.screen,
            paddingTop: Math.max(insets.top, 36),
            paddingBottom: Math.max(insets.bottom, 36),
          }}
        >
          {/* Top Warning Shield & Company Branding */}
          <View style={{ alignItems: "center", marginBottom: space.xl }}>
            <View
              style={{
                width: 64,
                height: 64,
                borderRadius: 16,
                backgroundColor: "#FFFFFF",
                alignItems: "center",
                justifyContent: "center",
                padding: 6,
                marginBottom: 16,
                shadowColor: "#000",
                shadowOffset: { width: 0, height: 3 },
                shadowOpacity: 0.2,
                shadowRadius: 6,
                elevation: 4,
              }}
            >
              <Image
                source={require("@/assets/workman-logo.png")}
                style={{ width: "100%", height: "100%", resizeMode: "contain" }}
              />
            </View>

            <View
              style={{
                width: 76,
                height: 76,
                borderRadius: 38,
                backgroundColor: "rgba(225, 29, 72, 0.15)",
                borderWidth: 2,
                borderColor: colors.danger,
                alignItems: "center",
                justifyContent: "center",
                marginBottom: 16,
              }}
            >
              <MapPin size={38} color={colors.danger} />
            </View>

            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: space.sm,
                flexWrap: "wrap",
                justifyContent: "center",
                backgroundColor: "rgba(225, 29, 72, 0.2)",
                paddingHorizontal: space.md,
                paddingVertical: space.sm,
                borderRadius: radius.full,
                marginBottom: space.md,
              }}
            >
              <ShieldAlert size={icon.inline} strokeWidth={icon.stroke} color={colors.danger} />
              <Text
                style={{
                  color: colors.danger,
                  fontWeight: "900",
                  fontSize: 12.5,
                  lineHeight: 17,
                  letterSpacing: 0.8,
                  textAlign: "center",
                }}
              >
                COMPANY POLICY ENFORCED
              </Text>
            </View>

            <Text
              style={{
                color: colors.text,
                fontSize: 24,
                fontWeight: "900",
                textAlign: "center",
                lineHeight: 30,
              }}
            >
              Location Must Be Turned ON
            </Text>

            <Text
              style={{
                color: colors.textDim,
                fontSize: 14,
                textAlign: "center",
                lineHeight: 21,
                marginTop: 10,
              }}
            >
              Workman Mobile tracks your device location (GPS) only while you are on shift —
              from attendance clock-in to clock-out — for job dispatch, arrival verification
              and field safety. Tracking stops when you clock out. In accordance with company
              policy, job orders, attendance, and dispatch functions are locked until location
              is enabled. Android requires the "Allow all the time" permission so on-shift
              tracking keeps working while your phone is locked or the app is in the
              background.
            </Text>
          </View>

          {/* Status Cards */}
          <View style={{ gap: layout.stack, marginBottom: space.xl }}>
            {/* GPS Hardware Status */}
            <View
              style={{
                backgroundColor: colors.surface,
                borderRadius: radius.md,
                padding: space.md,
                borderWidth: 1.5,
                borderColor: state.servicesEnabled ? colors.success : colors.danger,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: space.md,
                flexWrap: "wrap",
              }}
            >
              <View style={{ flex: 1, minWidth: 150 }}>
                <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>
                  Device GPS / Location
                </Text>
                <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>
                  {state.servicesEnabled
                    ? "Turned on in phone settings"
                    : "Turned OFF on device — GPS is required"}
                </Text>
              </View>

              <View
                style={{
                  backgroundColor: state.servicesEnabled
                    ? "rgba(16, 185, 129, 0.15)"
                    : "rgba(225, 29, 72, 0.15)",
                  paddingHorizontal: space.md,
                  paddingVertical: space.sm,
                  borderRadius: radius.full,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: space.xs,
                }}
              >
                {state.servicesEnabled ? (
                  <>
                    <CheckCircle2 size={icon.inline} strokeWidth={icon.stroke} color={colors.success} />
                    <Text style={{ color: colors.success, fontWeight: "800", fontSize: 13 }}>
                      ON
                    </Text>
                  </>
                ) : (
                  <>
                    <AlertTriangle size={icon.inline} strokeWidth={icon.stroke} color={colors.danger} />
                    <Text style={{ color: colors.danger, fontWeight: "800", fontSize: 13 }}>
                      OFF
                    </Text>
                  </>
                )}
              </View>
            </View>

            {/* Permission Status */}
            <View
              style={{
                backgroundColor: colors.surface,
                borderRadius: radius.md,
                padding: space.md,
                borderWidth: 1.5,
                borderColor: state.permissionGranted ? colors.success : colors.danger,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: space.md,
                flexWrap: "wrap",
              }}
            >
              <View style={{ flex: 1, minWidth: 150 }}>
                <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>
                  Location Permission
                </Text>
                <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>
                  {state.permissionGranted
                    ? "Allowed all the time — used only while you are on shift"
                    : state.foregroundGranted && !state.backgroundGranted
                    ? "Step 2 of 2: 'Allow all the time' is still needed so on-shift tracking works with the phone locked"
                    : "Step 1 of 2: permission not granted to the app yet"}
                </Text>
              </View>

              <View
                style={{
                  backgroundColor: state.permissionGranted
                    ? "rgba(16, 185, 129, 0.15)"
                    : "rgba(225, 29, 72, 0.15)",
                  paddingHorizontal: space.md,
                  paddingVertical: space.sm,
                  borderRadius: radius.full,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: space.xs,
                }}
              >
                {state.permissionGranted ? (
                  <>
                    <CheckCircle2 size={icon.inline} strokeWidth={icon.stroke} color={colors.success} />
                    <Text style={{ color: colors.success, fontWeight: "800", fontSize: 13 }}>
                      ALL TIME
                    </Text>
                  </>
                ) : (
                  <>
                    <AlertTriangle size={icon.inline} strokeWidth={icon.stroke} color={colors.danger} />
                    <Text style={{ color: colors.danger, fontWeight: "800", fontSize: 13 }}>
                      {state.foregroundGranted && !state.backgroundGranted ? "NEEDS 'ALL TIME'" : "DENIED"}
                    </Text>
                  </>
                )}
              </View>
            </View>
          </View>

          {/* Settings-step instructions: shown when the remaining step can
              only be completed in the system Settings page, so the
              technician knows exactly what to tap there and that the app
              unlocks by itself when they come back. */}
          {settingsStep && (
            <View
              style={{
                backgroundColor: colors.surface,
                borderRadius: radius.md,
                padding: space.md,
                borderWidth: 1.5,
                borderColor: colors.primary,
                marginBottom: space.xl,
              }}
            >
              <Text style={{ color: colors.text, fontWeight: "800", fontSize: 15, lineHeight: 21, marginBottom: space.sm }}>
                {backgroundViaSettings
                  ? "Finish in Settings — 30 seconds"
                  : "Allow location in Settings"}
              </Text>
              {[
                "Tap the green button below — it opens this app's Settings page.",
                "Tap Permissions, then Location.",
                "Choose “Allow all the time”.",
                "Come back to this app — it checks again automatically and unlocks.",
              ].map((line, i) => (
                <Text
                  key={i}
                  style={{ color: colors.textDim, fontSize: 14, lineHeight: 20, marginTop: i === 0 ? 0 : 4 }}
                >
                  {`${i + 1}. ${line}`}
                </Text>
              ))}
              {backgroundViaSettings && Platform.OS === "android" && (
                <Text style={{ color: colors.textDim, fontSize: 13, lineHeight: 18, marginTop: 8 }}>
                  Android does not offer "Allow all the time" in the pop-up dialog — Settings is
                  the only place it can be switched on.
                </Text>
              )}
            </View>
          )}

          {/* Action Buttons */}
          <View style={{ gap: space.md }}>
            {!state.servicesEnabled && (
              <Button
                title="Turn on device location (GPS)"
                size="lg"
                onPress={handleEnableGps}
                style={{ backgroundColor: colors.danger }}
                icon={<Settings size={icon.control} strokeWidth={icon.stroke} color="#fff" />}
              />
            )}

            {!state.permissionGranted && (
              <Button
                title={
                  !state.foregroundGranted
                    ? state.foregroundCanAskAgain
                      ? "Grant location permission"
                      : "Open Settings to allow location"
                    : backgroundViaSettings
                    ? "Open Settings — set 'Allow all the time'"
                    : "Allow location 'All the time'"
                }
                size="lg"
                onPress={handleGrantPermission}
                style={{ backgroundColor: colors.primary }}
                icon={<MapPin size={icon.control} strokeWidth={icon.stroke} color="#fff" />}
              />
            )}

            <Button
              title={checking ? "Verifying location…" : "Check status again"}
              variant="secondary"
              size="lg"
              loading={checking}
              onPress={() => {
                void haptic.press();
                void verify();
              }}
              icon={<RefreshCw size={icon.control} strokeWidth={icon.stroke} color={colors.text} />}
            />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}
