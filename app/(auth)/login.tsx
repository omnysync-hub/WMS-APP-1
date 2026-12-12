import { useEffect, useMemo, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Text,
  ScrollView,
  View,
} from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { Redirect, useRouter } from "expo-router";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { Button } from "@/components/ui/Button";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { BrandBackdrop } from "@/components/ui/BrandBackdrop";
import { loginWithPassword } from "@/services/authService";
import { registerForPushNotifications } from "@/services/pushNotificationService";
import { hydrateEnrollmentEmbedding } from "@/services/face/enrollmentService";
import { plainFaceError } from "@/services/face/onnxSessions";
import { AppVersionLabel } from "@/components/ui/AppVersionLabel";
import { prepareTechnicianLocation } from "@/services/technicianLocationGate";
import { LoginError } from "@/services/loginErrors";
import { useAuthStore } from "@/store/authStore";
import { SKIP_LOGIN } from "@/constants/dev";
import {  colors, radius, space, type, input as inputToken, layout, depth } from "@/constants/theme";

export default function LoginScreen() {
  const router = useRouter();
  const { isAuthenticated, employee, isHydrated } = useAuthStore();
  const sessionReadFailed = useAuthStore((s) => s.sessionReadFailed);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [bioAvailable, setBioAvailable] = useState(false);
  const [errorKind, setErrorKind] = useState<LoginError["kind"] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lockRemainingSec, setLockRemainingSec] = useState<number | null>(null);

  useEffect(() => {
    if (SKIP_LOGIN) return;
    void (async () => {
      // Hardening A8: biometric capability probes can reject on OEM
      // builds — an unguarded throw here was an unhandled rejection on
      // every login-screen mount.
      try {
        const enabled = await SecureStore.getItemAsync("wms_bio_enabled");
        const hasHw = await LocalAuthentication.hasHardwareAsync();
        const enrolled = await LocalAuthentication.isEnrolledAsync();
        setBioAvailable(enabled === "1" && hasHw && enrolled);
        if (enabled === "1" && hasHw && enrolled) void tryBiometric();
      } catch {
        setBioAvailable(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (lockRemainingSec == null || lockRemainingSec <= 0) return;
    const id = setInterval(() => {
      setLockRemainingSec((s) => (s == null || s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [lockRemainingSec != null && lockRemainingSec > 0]);

  async function tryBiometric() {
    // Hardening A8: called fire-and-forget from the mount effect and the
    // biometric button — wrap the whole flow so no step can reject into
    // the void.
    try {
      const enabled = await SecureStore.getItemAsync("wms_bio_enabled");
      if (enabled !== "1") return;
      const hasHw = await LocalAuthentication.hasHardwareAsync();
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      if (!hasHw || !enrolled) return;
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: "Unlock Workman Companion",
        fallbackLabel: "Use password",
      });
      if (result.success && useAuthStore.getState().isAuthenticated) {
        routeAfterLogin(useAuthStore.getState().employee?.role);
      }
    } catch {
      /* biometric unavailable — password sign-in remains */
    }
  }

  function routeAfterLogin(role?: string | null) {
    if (role === "technician") router.replace("/(tabs)/dashboard" as never);
    else router.replace("/(tabs)/attendance");
  }

  async function finishLogin(emp: { id: string; role: string }) {
    // Audit fix 5(c): the session is ALREADY saved when this runs. None
    // of these post-steps may fail the sign-in or block routing — a push
    // or location-prep throw used to surface as a login error on a
    // successful login. Each failure is recorded on its own surface
    // instead (push status → dashboard banner; telemetry status →
    // dashboard banner) and routing always happens.
    try {
      await SecureStore.setItemAsync("wms_bio_enabled", "1");
    } catch {
      /* biometric unlock just stays off */
    }
    try {
      // Records its own ok/failure status for the dashboard banner.
      await registerForPushNotifications(emp.id);
    } catch {
      /* registerForPushNotifications is designed not to throw; belt and braces */
    }
    // Warm the on-device face cache. A failure here must NOT be swallowed:
    // record it so the attendance screen can retry against the server record
    // instead of wrongly sending an enrolled employee back to face setup.
    void hydrateEnrollmentEmbedding(emp.id)
      .then(() => useAuthStore.getState().setFaceHydrationError(null))
      .catch((e: unknown) =>
        useAuthStore
          .getState()
          .setFaceHydrationError(
            plainFaceError(e, "Could not load your saved face data.")
          )
      );
    if (emp.role === "technician") {
      // Raw Android/iOS permission dialogs only — no policy screen.
      try {
        await prepareTechnicianLocation(emp.id);
      } catch (e) {
        // Location prep failed after a successful sign-in: record it on
        // the telemetry surface so the dashboard banner tells the
        // technician (and they can tell the office) instead of the
        // failure vanishing or masquerading as a login error.
        try {
          const { setTelemetryStatus } = await import("@/services/telemetryStatus");
          setTelemetryStatus(
            "start-failed",
            e instanceof Error ? `location-prep: ${e.message}` : "location-prep failed"
          );
        } catch {
          /* ignore */
        }
      }
    }
    routeAfterLogin(emp.role);
  }

  async function onLogin() {
    if (!identifier.trim() || !password.trim()) {
      setErrorKind("credentials");
      setErrorMessage("Enter your username (or phone/email) and password.");
      return;
    }
    setLoading(true);
    setErrorKind(null);
    setErrorMessage(null);
    setLockRemainingSec(null);
    try {
      const { employee: emp } = await loginWithPassword({
        identifier: identifier.trim(),
        password,
      });
      await finishLogin(emp);
    } catch (e: unknown) {
      if (e instanceof LoginError) {
        setErrorKind(e.kind);
        if (e.kind === "deactivated") {
          setErrorMessage(
            e.message || "Your mobile access has been disabled — contact your admin or HR."
          );
        } else if (e.kind === "locked") {
          const secs =
            e.remainingSeconds ??
            (e.remainingMinutes != null ? e.remainingMinutes * 60 : null) ??
            (e.lockedUntil
              ? Math.max(
                  0,
                  Math.ceil((new Date(e.lockedUntil).getTime() - Date.now()) / 1000)
                )
              : null);
          setLockRemainingSec(secs);
          setErrorMessage(
            secs != null && secs > 0
              ? `Account locked. Try again in ${formatCountdown(secs)}.`
              : e.message || "Account is temporarily locked. Try again later."
          );
        } else if (e.kind === "device") {
          setErrorMessage(
            "This account is active on another phone. Sign out on that phone, or ask admin/HR to reset the mobile session."
          );
        } else {
          setErrorMessage(e.message);
        }
      } else {
        setErrorKind("unknown");
        setErrorMessage(e instanceof Error ? e.message : "Could not sign in. Try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  const lockBanner = useMemo(() => {
    if (errorKind !== "locked") return null;
    if (lockRemainingSec != null && lockRemainingSec > 0) {
      return `Locked — try again after ${formatCountdown(lockRemainingSec)}`;
    }
    return errorMessage;
  }, [errorKind, lockRemainingSec, errorMessage]);

  if (SKIP_LOGIN) {
    return (
      <Redirect
        href={
          employee?.role === "technician" || !employee
            ? ("/(tabs)/dashboard" as never)
            : "/(tabs)/attendance"
        }
      />
    );
  }

  if (isHydrated && isAuthenticated) {
    return (
      <Redirect
        href={employee?.role === "technician" ? ("/(tabs)/dashboard" as never) : "/(tabs)/attendance"}
      />
    );
  }

  const lockedOut = errorKind === "locked" && (lockRemainingSec ?? 0) > 0;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, backgroundColor: colors.background }}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          paddingHorizontal: layout.screen,
          paddingTop: layout.screenTop,
          paddingBottom: layout.screenBottom,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <BrandBackdrop height={420} />
        <View style={{ alignItems: "center", marginBottom: space.xl }}>
          <View
            style={{
              width: 116,
              height: 116,
              borderTopLeftRadius: 52,
              borderTopRightRadius: 52,
              borderBottomRightRadius: 52,
              borderBottomLeftRadius: 20,
              backgroundColor: "#FFFFFF",
              alignItems: "center",
              justifyContent: "center",
              padding: 10,
              marginBottom: space.lg,
              ...depth.raised,
              borderWidth: 1,
              borderColor: "rgba(140,255,205,0.55)",
              shadowColor: colors.primary,
              shadowOpacity: 0.65,
              shadowRadius: 26,
              shadowOffset: { width: 0, height: 10 },
              elevation: 10,
            }}
          >
            <Image
              source={require("@/assets/workman-logo.png")}
              style={{ width: "100%", height: "100%", resizeMode: "contain" }}
            />
            <View className="absolute -right-1.5 -top-1.5 h-4 w-4 rounded-full border-2 border-background bg-accent" />
          </View>
          <Text
            style={{
              color: colors.focus,
              fontSize: 14,
              lineHeight: 20,
              fontWeight: "900",
              letterSpacing: 1.8,
              textAlign: "center",
            }}
          >
            WORKMAN SERVICES
          </Text>
          <Text style={{ color: colors.text, marginTop: 4, textAlign: "center", ...type.hero }}>
            Field Companion
          </Text>
          <Text
            style={{
              color: colors.textMuted,
              marginTop: space.xs,
              textAlign: "center",
              ...type.subtitle,
            }}
          >
            Sign in with your work username and password from admin or HR.
          </Text>
          {sessionReadFailed ? (
            <Text
              style={{
                color: colors.danger,
                marginTop: space.sm,
                textAlign: "center",
                fontSize: 14,
              }}
            >
              Couldn't read your saved sign-in on this phone — please sign in again.
            </Text>
          ) : null}
        </View>

        <View
          className="border border-brand-bright/25 bg-card/90 p-5 shadow-2xl shadow-primary/20"
          style={{ borderTopLeftRadius: 30, borderTopRightRadius: 30, borderBottomRightRadius: 30, borderBottomLeftRadius: 12 }}
        >
        {errorKind === "deactivated" && (
          <InlineBanner title="Access disabled" detail={errorMessage ?? undefined} tone="error" />
        )}
        {errorKind === "locked" && (
          <InlineBanner
            title="Account locked"
            detail={
              lockBanner
                ? `${lockBanner} This is not a wrong-password error — wait, then try again.`
                : undefined
            }
            tone="warn"
          />
        )}
        {errorKind === "device" && (
          <InlineBanner title="Already signed in elsewhere" detail={errorMessage ?? undefined} tone="warn" />
        )}
        {(errorKind === "credentials" || errorKind === "unknown") && errorMessage && (
          <InlineBanner title="Could not sign in" detail={errorMessage} tone="error" />
        )}

        <Text style={{ color: colors.textDim, marginBottom: space.xs, ...type.label }}>
          Username
        </Text>
        <TextField
          testID="login-username"
          value={identifier}
          onChangeText={setIdentifier}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="username, phone, or email"
          placeholderTextColor={colors.textDim}
          editable={!lockedOut}
          error={errorKind === "credentials" ? "Check the username and password, then try again." : undefined}
          accessibilityLabel="Username"
          style={inputStyle}
        />

        <Text
          style={{
            color: colors.textDim,
            marginTop: space.lg,
            marginBottom: space.xs,
            ...type.label,
          }}
        >
          Password
        </Text>
        <TextField
          testID="login-password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          placeholder="Password from admin or HR"
          placeholderTextColor={colors.textDim}
          editable={!lockedOut}
          accessibilityLabel="Password"
          style={inputStyle}
        />

        <Button
          testID="login-submit"
          title="Sign in"
          loading={loading}
          onPress={onLogin}
          disabled={lockedOut}
          size="lg"
          style={{ marginTop: space.xl }}
        />

        {bioAvailable && (
          <Button
            title="Unlock with fingerprint"
            variant="secondary"
            size="lg"
            onPress={() => void tryBiometric()}
            style={{ marginTop: space.md }}
          />
        )}
        </View>

        {__DEV__ ? (
          <PressableScale
            onPress={() => router.push("/(auth)/switch-tenant")}
            style={{ marginTop: space.xl, minHeight: 48, justifyContent: "center" }}
          >
            <Text style={{ color: colors.textDim, textAlign: "center", ...type.caption }}>
              Connection settings
            </Text>
          </PressableScale>
        ) : null}

        <View style={{ marginTop: space.xl }}>
          <AppVersionLabel />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function formatCountdown(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m <= 0) return `${s}s`;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

const inputStyle = { ...inputToken, fontSize: 17, minHeight: 56 };
