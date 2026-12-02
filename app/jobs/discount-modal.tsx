import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { fetchJob, isQueuedOfflineResult, transitionJob } from "@/services/jobsService";
import { useAuthStore } from "@/store/authStore";
import { colors } from "@/constants/theme";
import { toast } from "@/store/toastStore";
import { haptic } from "@/lib/haptics";

import { calculateJobBilling, formatMoney, parseJobLine } from "@/lib/jobLineFormat";
import type { JobDiscountRequest, JobItem } from "@/types";

type DiscountType = "percent" | "amount";

/**
 * Statuses where the server accepts a technician discount request — mirrors
 * JobsService.requestJobDiscount in the ERP exactly. The finish/end stage
 * statuses (AwaitingFeedback, CompletedPendingVerification) were missing,
 * so a discount requested while finishing/after completion could never be
 * sent from the app even though the ERP accepts it there.
 */
const REQUESTABLE = new Set([
  "InProgress",
  "Paused",
  "AwaitingFeedback",
  "CompletedPendingVerification",
]);

function lineGross(it: JobItem) {
  const line = parseJobLine(it);
  const rate = Number(line.unitRate ?? it.unitRate ?? it.unitPrice ?? 0);
  // Same quantity rule as the ERP discount base: actual ?? planned, as-is.
  // (The old `qty > 0 ? qty : 1` fallback billed one unit for a line whose
  // recorded usage was 0, inflating the discount base.)
  const qty = Number(it.quantityActual ?? it.quantityPlanned ?? 0);
  return Math.max(0, rate * qty);
}

export default function DiscountModal() {
  const { jobId, itemId: preselectedItemId } = useLocalSearchParams<{
    jobId: string;
    itemId?: string;
  }>();
  const router = useRouter();
  const qc = useQueryClient();
  const actor = useAuthStore((s) => s.employee?.name) ?? "Technician";

  const jobQuery = useQuery({
    queryKey: ["job", jobId],
    enabled: Boolean(jobId),
    queryFn: () => fetchJob(jobId!),
  });
  const job = jobQuery.data;
  const rawItems = job?.items ?? [];
  // Discount targets = every billable job line (client feedback 2026-12-02):
  // the old filter dropped 0-priced lines (lineGross > 0) and every
  // equipment-classified line, so inventory the technician used — e.g.
  // copper pipe / brackets priced PKR 0 — could never be selected. The only
  // non-billable lines are unpriced equipment specs, excluded with exactly
  // the predicate calculateJobBilling uses. A discount on a PKR 0 line
  // computes to 0 and the ERP rejects it; the line is still listed and
  // becomes functional once the office prices the product.
  const items = rawItems.filter((it) => {
    const line = parseJobLine(it);
    return !(line.isEquipment && (!line.unitRate || line.unitRate <= 0));
  });
  const requests: JobDiscountRequest[] = job?.discountRequests ?? [];
  const pending = requests.find((r) => r.status === "pending");

  // "" = whole job, otherwise a specific line
  const [scopeItemId, setScopeItemId] = useState<string>(preselectedItemId || "");
  const [discountType, setDiscountType] = useState<DiscountType>("amount");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (scopeItemId && rawItems.length > 0 && !items.some((it) => it.id === scopeItemId)) {
      setScopeItemId("");
    }
  }, [scopeItemId, rawItems.length, items]);

  const billing = useMemo(() => calculateJobBilling(job ?? {}), [job]);
  // Server totals win when present (same math as ERP finalize).
  const gross = job?.billingSummary?.gross ?? billing.grossTotal;
  const existingDiscount = job?.billingSummary?.discount ?? Math.max(0, Number(job?.discountAmount ?? 0));
  // The ERP caps a NEW discount at the PRE-TAX remaining net
  // (JobsService.computeRequestedDiscount vs computeJobTotals net =
  // gross − approved discount). This modal previously capped against
  // billingSummary.net when present but the TAX-INCLUSIVE netTotal in its
  // fallback — two different caps for the same request, and the looser one
  // let requests through that the ERP then rejected.
  const preTaxNet = job?.billingSummary?.net ?? billing.netBeforeTax;
  // What the customer actually pays today (tax-inclusive) — display only.
  const amountDue = job?.billingSummary?.customerPays ?? billing.netTotal;
  const taxAmount = job?.billingSummary?.tax?.taxAmount ?? billing.taxAmount;
  const selectedItem = items.find((it) => it.id === scopeItemId);
  const base = selectedItem ? lineGross(selectedItem) : gross;

  const numericValue = Number(value);
  const computed =
    Number.isFinite(numericValue) && numericValue > 0
      ? Math.round((discountType === "percent" ? (base * numericValue) / 100 : numericValue) * 100) / 100
      : 0;
  let limitError = "";
  if (discountType === "percent" && numericValue > 100) limitError = "Percentage must be between 0 and 100.";
  else if (discountType === "amount" && numericValue > base) limitError = `Cannot exceed ${formatMoney(base)}.`;
  else if (computed > preTaxNet) limitError = `Cannot exceed the remaining billable amount (${formatMoney(preTaxNet)}).`;
  // Preview of the tax-inclusive due AFTER this discount: tax is recomputed
  // on the reduced base (an exclusive tax shrinks with the discount), it is
  // not simply amountDue − computed. Goes through calculateJobBilling so
  // split (services/goods) tax rates are handled the same way as everywhere
  // else in the app.
  const dueAfter =
    computed > 0
      ? calculateJobBilling({ ...(job ?? {}), discountAmount: existingDiscount + computed }).netTotal
      : amountDue;

  const mutation = useMutation({
    mutationFn: () =>
      transitionJob(jobId!, {
        action: "request_discount",
        discountType,
        discountValue: numericValue,
        itemId: scopeItemId || undefined,
        reason: reason.trim(),
        actor,
      }),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["job", jobId] });
      // apiRequest resolves `{ queued: true }` when the request never
      // reached the ERP (network failure) — reporting that as "sent" made
      // discount requests silently disappear (a queued request the server
      // later rejects is dropped by the sync drain with no feedback).
      if (isQueuedOfflineResult(data)) {
        toast(
          "Offline — discount request queued, NOT sent yet. It will send when you reconnect; check the job before re-sending.",
          "error"
        );
        router.back();
        return;
      }
      toast("Discount request sent to office", "success");
      router.back();
    },
    onError: (e: Error) => {
      toast(e.message, "error");
      Alert.alert("Couldn't send", e.message);
    },
  });

  const canRequest = job && REQUESTABLE.has(String(job.status)) && !job.isFoc && !pending;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
    >
      <Text style={{ color: colors.text, fontSize: 20, fontWeight: "800" }}>Ask for discount</Text>
      <Text style={{ color: colors.textMuted, marginTop: 6, marginBottom: 16, lineHeight: 20 }}>
        Request a percentage or fixed discount with a reason. The office approves it before the bill is closed.
      </Text>

      {jobQuery.isLoading ? (
        <ActivityIndicator color={colors.primary} size="large" />
      ) : jobQuery.isError || !job ? (
        <View>
          <InlineBanner title="Couldn't load job" detail="Refresh the job and try again." tone="error" />
          <Button title="Try again" variant="secondary" onPress={() => void jobQuery.refetch()} />
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          {/* Amount due + request history */}
          <View style={{ padding: 14, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 6 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ color: colors.textMuted }}>Job total</Text>
              <Text style={{ color: colors.text, fontWeight: "700" }}>{formatMoney(gross)}</Text>
            </View>
            {(job.discountAmount ?? 0) > 0 ? (
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: "#FBBF24" }}>Approved discount</Text>
                <Text style={{ color: "#FBBF24", fontWeight: "700" }}>- {formatMoney(Number(job.discountAmount))}</Text>
              </View>
            ) : null}
            {taxAmount > 0 ? (
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: colors.textMuted }}>Sales tax</Text>
                <Text style={{ color: colors.text, fontWeight: "700" }}>+ {formatMoney(taxAmount)}</Text>
              </View>
            ) : null}
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ color: colors.text, fontWeight: "800" }}>Amount due</Text>
              <Text style={{ color: colors.text, fontWeight: "900" }}>{formatMoney(amountDue)}</Text>
            </View>
          </View>

          {requests.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.textDim, fontWeight: "700" }}>Your requests</Text>
              {requests.map((r) => (
                <View
                  key={r.id}
                  style={{ padding: 12, borderRadius: 10, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <Text style={{ color: colors.text, fontWeight: "700" }}>
                      {r.discountType === "percent" ? `${r.discountValue}%` : formatMoney(r.discountValue)} ·{" "}
                      {formatMoney(r.approvedAmount ?? r.requestedAmount)}
                    </Text>
                    <Text
                      style={{
                        fontWeight: "800",
                        color: r.status === "approved" ? colors.success : r.status === "rejected" ? colors.danger : "#FBBF24",
                      }}
                    >
                      {r.status === "pending" ? "Waiting for office" : r.status === "approved" ? "Approved" : r.status === "rejected" ? "Declined" : r.status}
                    </Text>
                  </View>
                  <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>{r.reason}</Text>
                  {r.decisionNote ? (
                    <Text style={{ color: colors.textDim, fontSize: 12, marginTop: 2 }}>Office: {r.decisionNote}</Text>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          {job.isFoc ? (
            <InlineBanner title="FOC job" detail="There is nothing to discount on an FOC job." tone="info" />
          ) : !REQUESTABLE.has(String(job.status)) ? (
            <InlineBanner
              title="Discount not available"
              detail="Discounts can be requested while finishing the job, from the Finish Job flow — not after the job has been finished."
              tone="warn"
            />
          ) : pending ? (
            <InlineBanner title="Request pending" detail="Wait for the office decision before sending another request." tone="info" />
          ) : null}

          {canRequest ? (
            <View style={{ gap: 10 }}>
              <Text style={{ color: colors.textDim, fontWeight: "700" }}>Apply to</Text>
              <View style={{ gap: 8 }}>
                {[{ id: "", label: "Whole job", total: gross }, ...items.map((it) => ({ id: it.id, label: parseJobLine(it).title, total: lineGross(it) }))].map(
                  (opt) => {
                    const active = scopeItemId === opt.id;
                    return (
                      <Pressable
                        key={opt.id || "job"}
                        onPress={() => {
                          void haptic.select();
                          setScopeItemId(opt.id);
                        }}
                        style={{
                          padding: 12,
                          borderRadius: 12,
                          backgroundColor: active ? colors.primaryMuted : colors.surface,
                          borderWidth: 1.5,
                          borderColor: active ? colors.primary : colors.border,
                          flexDirection: "row",
                          justifyContent: "space-between",
                          gap: 10,
                        }}
                      >
                        <Text style={{ color: colors.text, fontWeight: "700", flex: 1 }}>{opt.label}</Text>
                        <Text style={{ color: colors.text, fontWeight: "700" }}>{formatMoney(opt.total)}</Text>
                      </Pressable>
                    );
                  }
                )}
              </View>

              <Text style={{ color: colors.textDim, fontWeight: "700" }}>Discount type</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {(["amount", "percent"] as DiscountType[]).map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => {
                      void haptic.select();
                      setDiscountType(t);
                    }}
                    style={{
                      flex: 1,
                      paddingVertical: 12,
                      borderRadius: 10,
                      alignItems: "center",
                      backgroundColor: discountType === t ? colors.primary : colors.surface,
                      borderWidth: 1,
                      borderColor: discountType === t ? colors.primary : colors.border,
                    }}
                  >
                    <Text style={{ color: discountType === t ? "#fff" : colors.text, fontWeight: "700" }}>
                      {t === "amount" ? "Fixed (PKR)" : "Percent (%)"}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <TextInput
                value={value}
                onChangeText={setValue}
                keyboardType="decimal-pad"
                placeholder={discountType === "percent" ? "e.g. 10" : "e.g. 500"}
                placeholderTextColor={colors.textDim}
                style={[field, limitError ? { borderColor: colors.danger, borderWidth: 1.5 } : null]}
              />
              {limitError ? (
                <Text style={{ color: colors.danger, fontSize: 12, fontWeight: "700" }}>⚠️ {limitError}</Text>
              ) : computed > 0 ? (
                <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                  Discount {formatMoney(computed)} · amount due would be {formatMoney(Math.max(0, dueAfter))}
                </Text>
              ) : null}

              <TextInput
                value={reason}
                onChangeText={setReason}
                placeholder="Reason (required) — e.g. customer loyalty, minor delay"
                placeholderTextColor={colors.textDim}
                multiline
                style={[field, { minHeight: 70, textAlignVertical: "top" }]}
              />

              <Button
                title="Send request"
                loading={mutation.isPending}
                style={{ marginTop: 8 }}
                onPress={() => {
                  if (!Number.isFinite(numericValue) || numericValue <= 0) {
                    Alert.alert("Enter a value", "Please enter a valid discount.");
                    return;
                  }
                  if (limitError) {
                    void haptic.error();
                    Alert.alert("Discount limit exceeded", limitError);
                    return;
                  }
                  if (reason.trim().length < 3) {
                    Alert.alert("Reason required", "Please say why the customer is getting a discount.");
                    return;
                  }
                  mutation.mutate();
                }}
                disabled={Boolean(limitError) || !value.trim() || reason.trim().length < 3}
              />
            </View>
          ) : (
            <Button title="Go back" variant="secondary" onPress={() => router.back()} />
          )}
        </View>
      )}
    </ScrollView>
  );
}

const field = {
  backgroundColor: colors.surface,
  borderColor: colors.border,
  borderWidth: 1,
  borderRadius: 12,
  color: colors.text,
  padding: 12,
  minHeight: 48,
} as const;
