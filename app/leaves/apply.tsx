import { useMemo, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { Chip } from "@/components/ui/Chip";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { applyLeave, fetchLeaves } from "@/services/leavesService";
import { pktTodayKey } from "@/lib/pktTime";
import { useAuthStore } from "@/store/authStore";
import {  colors, input as inputToken, layout, space, type, radius, tapMin } from "@/constants/theme";

const TYPES = [
  { key: "annual", label: "Annual" },
  { key: "casual", label: "Casual" },
  { key: "sick", label: "Sick" },
  { key: "unpaid", label: "Unpaid" },
] as const;

const CHIPS = ["Medical appointment", "Family event", "Personal rest"];

function parseIsoDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? date
    : null;
}

function todayPkt(): Date {
  // The Pakistan calendar day as a UTC-midnight Date, directly comparable
  // with parseIsoDate results — "has the start date passed" is judged
  // against the PKT day, not the device's own day.
  return parseIsoDate(pktTodayKey())!;
}

export default function ApplyLeaveScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const employee = useAuthStore((s) => s.employee);
  const [leaveType, setLeaveType] = useState<string>("casual");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");

  const leaves = useQuery({
    queryKey: ["leaves", employee?.id],
    enabled: !!employee?.id,
    queryFn: () => fetchLeaves(employee!.id),
  });

  const leaveTypeId = useMemo(() => {
    const bal = leaves.data?.balances?.[leaveType];
    return bal?.leaveTypeId as string | undefined;
  }, [leaves.data, leaveType]);

  const dateRange = useMemo(() => {
    const start = parseIsoDate(startDate);
    const end = parseIsoDate(endDate);
    if (!start || !end || end < start) return null;
    return Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
  }, [startDate, endDate]);

  const mutation = useMutation({
    mutationFn: () =>
      applyLeave({
        employeeId: employee!.id,
        leaveTypeId,
        leaveType,
        startDate,
        endDate,
        reason: reason || "Personal leave",
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["leaves"] });
      Alert.alert("Submitted", "Leave request sent for manager approval.");
      router.back();
    },
    onError: (e: Error) => Alert.alert("Failed", e.message),
  });

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }} keyboardShouldPersistTaps="handled">
      <ScreenHeader title="Apply for leave" subtitle="Choose the type and dates. Your manager approves the request." />
      <Text style={{ color: colors.textDim, marginBottom: space.xs, ...type.label }}>Leave type</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginBottom: space.lg }}>
        {TYPES.map((t) => (
          <Chip key={t.key} label={t.label} selected={leaveType === t.key} onPress={() => setLeaveType(t.key)} />
        ))}
      </View>

      <Text style={{ color: colors.textDim, marginBottom: space.xs, ...type.label }}>Start date (YYYY-MM-DD)</Text>
      <TextField
        value={startDate}
        onChangeText={(value) => setStartDate(value.replace(/[^0-9-]/g, "").slice(0, 10))}
        keyboardType="numbers-and-punctuation"
        placeholder="YYYY-MM-DD"
        placeholderTextColor={colors.placeholder}
        style={field}
      />

      <Text style={{ color: colors.textDim, marginTop: space.lg, marginBottom: space.xs, ...type.label }}>
        End date (YYYY-MM-DD)
      </Text>
      <TextField
        value={endDate}
        onChangeText={(value) => setEndDate(value.replace(/[^0-9-]/g, "").slice(0, 10))}
        keyboardType="numbers-and-punctuation"
        placeholder="YYYY-MM-DD"
        placeholderTextColor={colors.placeholder}
        style={field}
        valid={!!dateRange}
      />

      {dateRange ? (
        <Text style={{ color: colors.textMuted, marginTop: 8 }}>
          {dateRange} day{dateRange === 1 ? "" : "s"} of leave
        </Text>
      ) : null}

      <Text style={{ color: colors.textDim, marginTop: space.lg, marginBottom: space.xs, ...type.label }}>Reason</Text>
      <TextField
        value={reason}
        onChangeText={setReason}
        multiline
        placeholder="Why do you need leave?"
        placeholderTextColor={colors.placeholder}
        style={[field, { minHeight: 90, textAlignVertical: "top" }]}
      />

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.md }}>
        {CHIPS.map((c) => (
          <PressableScale
            key={c}
            onPress={() => setReason(c)}
            style={{
              minHeight: tapMin,
              justifyContent: "center",
              paddingHorizontal: space.md,
              paddingVertical: space.sm,
              borderRadius: radius.full,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surfaceElevated,
            }}
          >
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>{c}</Text>
          </PressableScale>
        ))}
      </View>

      <Button
        title="Submit leave request"
        loading={mutation.isPending}
        style={{ marginTop: space.xl }}
        onPress={() => {
          if (!startDate || !endDate) {
            Alert.alert("Dates required");
            return;
          }
          const start = parseIsoDate(startDate);
          const end = parseIsoDate(endDate);
          if (!start || !end) {
            Alert.alert("Check the dates", "Use a real date in YYYY-MM-DD format.");
            return;
          }
          if (start < todayPkt()) {
            Alert.alert("Start date has passed", "Choose today or a future date.");
            return;
          }
          if (end < start) {
            Alert.alert("Check the date range", "The end date cannot be before the start date.");
            return;
          }
          mutation.mutate();
        }}
      />
    </ScrollView>
  );
}

const field = inputToken;
