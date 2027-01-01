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
import { CalendarDays } from "lucide-react-native";
import { FieldLabel } from "@/components/ui/Look";
import { MonthPick, dayText } from "@/components/ui/MonthPick";
import { colors, icon, input as inputToken, layout, space, radius } from "@/constants/theme";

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
  const [picking, setPicking] = useState<"start" | "end" | null>(null);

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

  const today = pktTodayKey();
  const balance = leaves.data?.balances?.[leaveType];
  const typeLabel = TYPES.find((t) => t.key === leaveType)?.label.toLowerCase() ?? "";
  const after = balance && balance.allocated > 0 && dateRange ? balance.remaining - dateRange : null;

  function pickDay(day: string) {
    if (picking === "start") {
      setStartDate(day);
      if (!endDate || endDate < day) setEndDate(day);
      setPicking("end");
    } else {
      setEndDate(day);
      if (!startDate || startDate > day) setStartDate(day);
      setPicking(null);
    }
  }

  const dateField = (which: "start" | "end", label: string, value: string) => (
    <View style={{ flex: 1 }}>
      <FieldLabel>{label}</FieldLabel>
      <PressableScale
        accessibilityLabel={`${label}, ${value ? dayText(value) : "choose a day"}`}
        accessibilityState={{ expanded: picking === which }}
        onPress={() => setPicking((now) => (now === which ? null : which))}
        style={[inputToken, { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm }, picking === which ? { borderColor: colors.focus } : null]}
      >
        <Text style={{ color: value ? colors.text : colors.placeholder, fontSize: 15, lineHeight: 21, fontWeight: value ? "600" : "400" }}>{value ? dayText(value) : "Choose"}</Text>
        <CalendarDays size={icon.control} strokeWidth={icon.stroke} color={colors.textDim} />
      </PressableScale>
    </View>
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }} keyboardShouldPersistTaps="handled">
      <ScreenHeader clean title="Apply for leave" subtitle="Your manager approves the request." />
      <FieldLabel first>Leave type</FieldLabel>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
        {TYPES.map((t) => {
          const left = leaves.data?.balances?.[t.key];
          const on = leaveType === t.key;
          return (
            <PressableScale
              key={t.key}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => setLeaveType(t.key)}
              style={{ flexGrow: 1, flexBasis: "45%", minHeight: 68, justifyContent: "center", paddingHorizontal: layout.rowPadding, borderRadius: radius.lg, borderWidth: 1.5, borderColor: on ? colors.focus : colors.borderSubtle, backgroundColor: on ? colors.primarySoft : colors.surface }}
            >
              <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "600" }}>{t.label}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>{t.key === "unpaid" ? "No pay" : left ? `${left.remaining} left` : " "}</Text>
            </PressableScale>
          );
        })}
      </View>

      <View style={{ flexDirection: "row", gap: space.md }}>
        {dateField("start", "From", startDate)}
        {dateField("end", "To", endDate)}
      </View>
      {picking ? <MonthPick key={picking} from={startDate} to={endDate} min={picking === "end" && startDate ? startDate : today} onPick={pickDay} /> : null}

      {dateRange ? (
        <Text style={{ color: after != null && after < 0 ? colors.high : colors.focus, marginTop: space.md, fontSize: 15, lineHeight: 21 }}>
          {dateRange} {dateRange === 1 ? "day" : "days"}
          {after == null ? " of leave" : after < 0 ? `, but you have ${balance!.remaining} ${typeLabel} left` : `, ${after} ${typeLabel} left after this`}
        </Text>
      ) : null}

      <FieldLabel>Reason</FieldLabel>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginBottom: space.md }}>
        {CHIPS.map((c) => <Chip key={c} light label={c} selected={reason === c} onPress={() => setReason(c)} />)}
      </View>
      <TextField
        accessibilityLabel="Reason"
        value={reason}
        onChangeText={setReason}
        multiline
        placeholder="Why do you need leave?"
        placeholderTextColor={colors.placeholder}
        style={{ minHeight: 80, textAlignVertical: "top" }}
      />

      <Button
        title="Submit leave request"
        loading={mutation.isPending}
        style={{ marginTop: layout.rowPadding }}
        onPress={() => {
          if (!startDate || !endDate) {
            Alert.alert("Choose the dates", "Pick the first and the last day.");
            return;
          }
          const start = parseIsoDate(startDate);
          const end = parseIsoDate(endDate);
          if (!start || !end) {
            Alert.alert("Check the dates", "Choose both days again.");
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
