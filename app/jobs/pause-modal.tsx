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
import {  colors, input as inputToken, layout, space, type } from "@/constants/theme";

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

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }} keyboardShouldPersistTaps="handled">
      <ScreenHeader title="Pause job" subtitle="Note what is done, what remains, and when you will resume." />
      <Text style={{ color: colors.textDim, marginBottom: space.xs, ...type.label }}>Units fitted today</Text>
      <TextField
        value={doneToday}
        onChangeText={setDoneToday}
        keyboardType="number-pad"
        placeholder="e.g. 3"
        placeholderTextColor={colors.placeholder}
        style={field}
      />

      <Text style={{ color: colors.textDim, marginTop: space.lg, marginBottom: space.xs, ...type.label }}>
        Units remaining tomorrow
      </Text>
      <TextField
        value={remaining}
        onChangeText={setRemaining}
        keyboardType="number-pad"
        placeholder="e.g. 2"
        placeholderTextColor={colors.placeholder}
        style={field}
      />

      <Text style={{ color: colors.textDim, marginTop: space.lg, marginBottom: space.xs, ...type.label }}>
        Reason & scheduled resume
      </Text>
      <TextField
        value={reason}
        onChangeText={setReason}
        multiline
        placeholder="e.g. Daylight ended; resume 8am tomorrow"
        placeholderTextColor={colors.placeholder}
        style={[field, { minHeight: 100, textAlignVertical: "top" }]}
      />

      <Text style={{ color: colors.textDim, marginTop: space.lg, ...type.bodySmall }}>
        Optional tips · not required to resume later: stock usually stays with you on site.
        Returning parts to the storekeeper is rare. You may visit the accountant for partial
        hisaab if useful — Resume will still work without it.
      </Text>

      <Button
        title="Pause job"
        loading={mutation.isPending}
        style={{ marginTop: space.xl }}
        onPress={() => {
          if (!reason.trim()) {
            Alert.alert("Reason required");
            return;
          }
          mutation.mutate();
        }}
      />
    </ScrollView>
  );
}

const field = inputToken;
