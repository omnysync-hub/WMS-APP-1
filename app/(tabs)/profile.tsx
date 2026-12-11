import { ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { refreshProfile } from "@/services/authService";
import { fetchEnrollmentStatus } from "@/services/face/enrollmentService";
import { useAuthStore } from "@/store/authStore";
import { colors, space } from "@/constants/theme";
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
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
    >
      <ScreenHeader title="Profile" subtitle="Your details and face setup." />

      <Card>
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: "800" }}>{emp?.name}</Text>
        <Text style={{ color: colors.primary, marginTop: 4, fontWeight: "600" }}>{humanizeRole(emp?.role)}</Text>
        <Text style={{ color: colors.textMuted, marginTop: 8 }}>
          {emp?.designation ?? "—"} · {emp?.department ?? "—"}
        </Text>
        {emp?.phone || emp?.email ? (
          <Text style={{ color: colors.textDim, marginTop: 6, fontSize: 13 }}>
            {[emp.phone, emp.email].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
        {emp?.employmentType ? (
          <Text style={{ color: colors.textDim, marginTop: 6, fontSize: 13 }}>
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
        <Text style={{ color: colors.text, fontSize: 18, fontWeight: "800" }}>Face for attendance</Text>
        <Text style={{ color: colors.textMuted, marginTop: 6, fontSize: 15, lineHeight: 22 }}>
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
            title={enrollment.data?.faceEnrolled ? "Re-setup face" : "Set up face"}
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
