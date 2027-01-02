import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SyncStatusBanner } from "@/components/ui/SyncStatusBanner";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { useRouter } from "expo-router";
import { ScanFace } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { refreshProfile } from "@/services/authService";
import { fetchEnrollmentStatus } from "@/services/face/enrollmentService";
import { useAuthStore } from "@/store/authStore";
import { IconTile, ValueRow } from "@/components/ui/Look";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { colors, icon, space, layout } from "@/constants/theme";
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
  const details = (
    [
      ["Designation", emp?.designation],
      ["Department", emp?.department],
      ["Phone", emp?.phone],
      ["Email", emp?.email],
      ["Employment", emp?.employmentType ? humanizeRole(emp.employmentType) : null],
    ] as Array<[string, string | null | undefined]>
  ).filter((row): row is [string, string] => !!row[1]);
  const faceReady = !!enrollment.data?.faceEnrolled;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
      refreshControl={<RefreshControl refreshing={profile.isRefetching || enrollment.isRefetching} onRefresh={() => { void profile.refetch(); void enrollment.refetch(); }} tintColor={colors.focus} colors={[colors.focus]} progressBackgroundColor={colors.surfaceElevated} />}
    >
      <ScreenHeader clean title="Profile" subtitle="Your details and face setup." />
      <SyncStatusBanner />
      {profile.isError ? <InlineBanner title="Showing saved profile" detail="We couldn't refresh your details. Pull down to try again." tone="warn" /> : null}

      <Card style={{ marginBottom: layout.stack, alignItems: "center" }}>
        <View style={{ width: 80, height: 80, borderRadius: 40, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: space.md }}>
          <Text maxFontSizeMultiplier={1.2} style={{ color: colors.focus, fontSize: 28, lineHeight: 36, fontWeight: "700" }}>{(emp?.name ?? "?").trim().split(/\s+/).slice(0, 2).map((part: string) => part[0]?.toUpperCase()).join("") || "?"}</Text>
        </View>
        <Text style={{ color: colors.text, fontSize: 20, lineHeight: 27, fontWeight: "700", textAlign: "center" }}>{emp?.name}</Text>
        <Text style={{ color: colors.textMuted, marginTop: 2, fontSize: 15, lineHeight: 21 }}>{humanizeRole(emp?.role)}</Text>
      </Card>

      {details.length > 0 ? (
        <Card style={{ marginBottom: layout.stack, paddingVertical: space.xs }}>
          {details.map(([label, value], i) => <ValueRow key={label} label={label} value={value} divided={i > 0} />)}
        </Card>
      ) : null}

      {/* Face setup / re-setup. Always visible: when the ERP setting
          allowFaceReenrollment is off, the reason is stated here instead of
          the option silently disappearing. Re-enrolment itself goes through
          the existing enrollment screen + API and replaces the template;
          it requires this logged-in session (the enrollment API is
          self-scoped to the Bearer token's employee). */}
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <IconTile><ScanFace size={icon.row} strokeWidth={icon.stroke} color={colors.focus} /></IconTile>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "600" }}>Face for attendance</Text>
            <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>
              {enrollment.isLoading ? "Checking your face setup\u2026" : enrollment.isError ? "Could not check. Pull down to try again." : faceReady ? "Ready to use" : "Take your photos once"}
            </Text>
          </View>
          {enrollment.data ? <StatusBadge label={faceReady ? "Set up" : "Not set up"} tone={faceReady ? "approved" : "pending"} /> : null}
        </View>
        {enrollment.data ? (
          <Text style={{ color: colors.textMuted, marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.divider, fontSize: 14, lineHeight: 20 }}>
            {!faceReady ? "After that you check in with your face." : enrollment.data.allowFaceReenrollment ? "Setting it up again is unlocked. New photos replace your saved face." : "To change it, ask your admin or HR to unlock it first."}
          </Text>
        ) : null}
        <View style={{ marginTop: space.md }}>
          <Button
            title={enrollment.isLoading ? "Checking face setup…" : enrollment.data?.faceEnrolled ? "Re-setup face" : "Set up face"}
            loading={enrollment.isLoading}
            variant="outline"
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
