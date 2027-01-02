import { useRef, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { TextField } from "@/components/ui/TextField";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { isQueuedOfflineResult, newIdempotencyKey, transitionJob } from "@/services/jobsService";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";
import { Card } from "@/components/ui/Card";
import { FieldLabel, SplitBar, Stepper } from "@/components/ui/Look";
import { colors, layout, space } from "@/constants/theme";

export default function PauseModal() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const actor = useAuthStore((s) => s.employee?.name) ?? "Technician";
  const [doneToday, setDoneToday] = useState("");
  const [remaining, setRemaining] = useState("");
  const [reason, setReason] = useState("");

  // Hardening C7: one idempotency key per pause submit session — a
  // retry after a lost response reuses it instead of double-applying.
  const submitKeyRef = useRef<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => {
      const note = `Work paused for today: Fitted ${doneToday || "?"} units; ${
        remaining || "?"
      } units remaining for tomorrow. Reason: ${reason.trim()}`;
      if (!submitKeyRef.current) submitKeyRef.current = newIdempotencyKey("pause");
      return transitionJob(jobId!, { action: "pause", note, actor }, submitKeyRef.current);
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ["job", jobId] });
      qc.invalidateQueries({ queryKey: ["jobs"] });
      // Hardening C6: queued ≠ paused — say so instead of silently
      // closing as if the office had it.
      if (isQueuedOfflineResult(result)) {
        toast("Pause queued on this phone — not sent yet. It'll send when you're back online.", "error");
      } else {
        submitKeyRef.current = null;
      }
      router.back();
    },
    onError: (e: Error) => Alert.alert("Failed", e.message),
  });

  const done = Number(doneToday) || 0;
  const left = Number(remaining) || 0;
  const step = (value: string, set: (v: string) => void) => (delta: number) => set(String(Math.max(0, (Number(value) || 0) + delta)));
  const digits = (set: (v: string) => void) => (text: string) => set(text.replace(/[^0-9]/g, ""));

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }} keyboardShouldPersistTaps="handled">
      <ScreenHeader clean title="Pause job" subtitle="Say what is done and when you will be back." />
      <Card style={{ padding: layout.rowPadding }}>
        <SplitBar label={`${done} fitted, ${left} left`} parts={[{ value: done, color: colors.focus }, { value: left, color: colors.high }]} />
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md, marginTop: space.sm }}>
          <Text style={{ color: colors.textMuted, fontSize: 15, lineHeight: 21 }}>{done + left > 0 ? `${done} of ${done + left} units fitted` : "Set the units below"}</Text>
          {left > 0 ? <Text style={{ color: colors.high, fontSize: 15, lineHeight: 21, fontWeight: "600" }}>{left} left</Text> : null}
        </View>
      </Card>

      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space.md }}>
        <View style={{ flexGrow: 1, flexBasis: 150 }}>
          <FieldLabel>Fitted today</FieldLabel>
          <Stepper label="units fitted today" value={doneToday} placeholder="0" onText={digits(setDoneToday)} onStep={step(doneToday, setDoneToday)} />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 150 }}>
          <FieldLabel>Left for tomorrow</FieldLabel>
          <Stepper label="units left for tomorrow" value={remaining} placeholder="0" onText={digits(setRemaining)} onStep={step(remaining, setRemaining)} />
        </View>
      </View>

      <FieldLabel>Reason and when you resume</FieldLabel>
      <TextField
        accessibilityLabel="Reason and when you resume"
        value={reason}
        onChangeText={setReason}
        multiline
        placeholder="e.g. Daylight ended, resume 8am tomorrow"
        placeholderTextColor={colors.placeholder}
        style={{ minHeight: 84, textAlignVertical: "top" }}
      />

      <Text style={{ color: colors.textMuted, marginTop: space.md, fontSize: 14, lineHeight: 20 }}>
        Parts can stay with you on site, and you can resume any time. You may see the accountant for part payment, but it is not needed.
      </Text>

      <Button
        title="Pause job"
        loading={mutation.isPending}
        style={{ marginTop: layout.section }}
        onPress={() => {
          if (!reason.trim()) {
            Alert.alert("Reason required", "Say why you are pausing and when you will resume.");
            return;
          }
          mutation.mutate();
        }}
      />
    </ScrollView>
  );
}
