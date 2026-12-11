import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SyncStatusBanner } from "@/components/ui/SyncStatusBanner";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { refreshProfile } from "@/services/authService";
import { fetchEnrollmentStatus } from "@/services/face/enrollmentService";
import { useAuthStore } from "@/store/authStore";
import { colors, space, layout, type } from "@/constants/theme";
import { AppVersionLabel } from "@/components/ui/AppVersionLabel";

function humanizeRole(role?: string | null) {
  if (!role) return "Team member";
  return role
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function ProfileScreen() {
  const router = useRouter();
  const employee = useAuthStore((s) => s.employee);

  const profile = useQuery({
    queryKey: ["profile", employee?.id],
    enabled: !!employee?.id,
    queryFn: () => refreshProfile(employee!.id),
  });

  const enrollment = useQuery({
    queryKey: ["enrollment", employee?.id],
    enabled: !!employee?.id,
    queryFn: () => fetchEnrollmentStatus(employee!.id),
  });

  const emp = profile.data?.employee ?? employee;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
      refreshControl={<RefreshControl refreshing={profile.isRefetching || enrollment.isRefetching} onRefresh={() => { void profile.refetch(); void enrollment.refetch(); }} tintColor={colors.focus} colors={[colors.focus]} progressBackgroundColor={colors.surfaceElevated} />}
    >
      <ScreenHeader title="Profile" subtitle="Your details and face setup." />
      <SyncStatusBanner />
      {profile.isError ? <InlineBanner title="Showing saved profile" detail="We couldn't refresh your details. Pull down to try again." tone="warn" /> : null}

      <Card style={{ marginBottom: layout.stack }}>
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary, alignItems: "center", justifyContent: "center", marginBottom: space.md }}>
          <Text style={{ color: colors.focus, fontSize: 20, lineHeight: 26, fontWeight: "900" }}>{(emp?.name ?? "?").trim().split(/\s+/).slice(0, 2).map((part: string) => part[0]?.toUpperCase()).join("") || "?"}</Text>
        </View>
        <Text style={{ color: colors.text, ...type.heading }}>{emp?.name}</Text>
        <Text style={{ color: colors.focus, marginTop: space.xs, ...type.label }}>{humanizeRole(emp?.role)}</Text>
        <Text style={{ color: colors.textMuted, marginTop: space.sm, ...type.bodySmall }}>
          {emp?.designation ?? "—"} · {emp?.department ?? "—"}
        </Text>
        {emp?.phone || emp?.email ? (
          <Text style={{ color: colors.textDim, marginTop: space.sm, ...type.bodySmall }}>
            {[emp.phone, emp.email].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
        {emp?.employmentType ? (
          <Text style={{ color: colors.textDim, marginTop: space.sm, ...type.bodySmall }}>
            {humanizeRole(emp.employmentType)}
          </Text>
        ) : null}
      </Card>

      {/* Face setup / re-setup. Always visible: when the ERP setting
          allowFaceReenrollment is off, the reason is stated here instead of
          the option silently disappearing. Re-enrolment itself goes through
          the existing enrollment screen + API and replaces the template;
          it requires this logged-in session (the enrollment API is
          self-scoped to the Bearer token's employee). */}
      <Card>
        <Text style={{ color: colors.text, ...type.heading }}>Face for attendance</Text>
        <Text style={{ color: colors.textMuted, marginTop: space.sm, ...type.body }}>
          {enrollment.isLoading
            ? "Checking your face setup…"
            : !enrollment.data?.faceEnrolled
              ? "Not set up yet — take your enrollment photos once, then check in with your face."
              : enrollment.data.allowFaceReenrollment
                ? "Set up. Re-setup is unlocked — new photos will replace your saved face."
                : "Set up. Re-setup is locked by your admin — ask an admin/HR to unlock face re-registration for you in the software, then tap below."}
        </Text>
        <View style={{ marginTop: space.md }}>
          <Button
            title={enrollment.isLoading ? "Checking face setup…" : enrollment.data?.faceEnrolled ? "Re-setup face" : "Set up face"}
            loading={enrollment.isLoading}
            variant="secondary"
            onPress={() => router.push("/enrollment")}
          />
        </View>
      </Card>

      <View style={{ marginTop: space.xl }}>
        <AppVersionLabel />
      </View>
    </ScrollView>
  );
}
