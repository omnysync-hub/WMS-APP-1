import { useEffect, useMemo, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { FieldLabel, SplitBar, ValueRow, tint } from "@/components/ui/Look";
import { LoadingCards } from "@/components/ui/Skeleton";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { fetchJob, isQueuedOfflineResult, transitionJob } from "@/services/jobsService";
import { useAuthStore } from "@/store/authStore";
import { colors, layout, radius, space, tapMin } from "@/constants/theme";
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

  const changed = computed > 0 && !limitError;
  const shownDue = changed ? Math.max(0, dueAfter) : amountDue;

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
      // One message only (QA D5): the modal must be acknowledged;
      // a toast with the same text behind it was duplicate feedback.
      Alert.alert("Couldn't send", e.message);
    },
  });

  const canRequest = job && REQUESTABLE.has(String(job.status)) && !job.isFoc && !pending;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
    >
      <ScreenHeader clean title="Ask for discount" subtitle="The office approves it before the bill is closed." />

      {jobQuery.isLoading ? (
        <LoadingCards label="Loading job bill…" count={2} />
      ) : jobQuery.isError || !job ? (
        <View>
          <InlineBanner title="Couldn't load job" detail="Refresh the job and try again." tone="error" />
          <Button title="Try again" variant="secondary" onPress={() => void jobQuery.refetch()} />
        </View>
      ) : (
        <View style={{ gap: layout.stack }}>
          {/* What the customer pays, live, then how that number is made */}
          <Card>
            <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>{changed ? "Customer would pay" : "Customer pays"}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.sm }}>
              <Text maxFontSizeMultiplier={1.2} style={{ color: colors.text, fontSize: 32, lineHeight: 40, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{formatMoney(shownDue)}</Text>
              {changed ? <Text accessibilityLabel={`Before: ${formatMoney(amountDue)}`} style={{ color: colors.textDim, fontSize: 15, lineHeight: 21, textDecorationLine: "line-through" }}>{formatMoney(amountDue)}</Text> : null}
            </View>
            {changed ? (
              <View style={{ marginTop: space.md }}>
                <SplitBar label={`Discount ${formatMoney(computed)}`} parts={[{ value: shownDue, color: colors.focus }, { value: Math.max(0, amountDue - shownDue), color: colors.surfaceElevated }]} />
                <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20, marginTop: space.sm }}>Discount {formatMoney(computed)}</Text>
              </View>
            ) : null}
            {taxAmount > 0 || existingDiscount > 0 ? (
              <View style={{ marginTop: space.md, borderTopWidth: 1, borderTopColor: colors.divider }}>
                <ValueRow label="Job total" value={formatMoney(gross)} />
                {existingDiscount > 0 ? <ValueRow label="Approved discount" value={`- ${formatMoney(existingDiscount)}`} tone={colors.high} /> : null}
                {taxAmount > 0 ? <ValueRow label="Sales tax" value={`+ ${formatMoney(taxAmount)}`} /> : null}
                <ValueRow label="Amount due now" value={formatMoney(amountDue)} />
              </View>
            ) : null}
          </Card>

          {requests.length > 0 ? (
            <View>
              <FieldLabel first>Your requests</FieldLabel>
              <Card style={{ paddingVertical: space.xs }}>
                {requests.map((r, i) => (
                  <View key={r.id} style={{ paddingVertical: space.md, borderTopWidth: i ? 1 : 0, borderTopColor: colors.divider }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
                      <Text style={{ color: colors.text, fontWeight: "600", fontSize: 15, lineHeight: 21, flex: 1 }}>
                        {formatMoney(r.approvedAmount ?? r.requestedAmount)}{r.discountType === "percent" ? ` (${r.discountValue}%)` : ""}
                      </Text>
                      <Text style={{ fontWeight: "600", fontSize: 15, lineHeight: 21, color: r.status === "approved" ? colors.focus : r.status === "rejected" ? tint.newJob : colors.high }}>
                        {r.status === "pending" ? "Waiting for office" : r.status === "approved" ? "Approved" : r.status === "rejected" ? "Declined" : r.status}
                      </Text>
                    </View>
                    <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>{r.reason}</Text>
                    {r.decisionNote ? <Text style={{ color: colors.textDim, fontSize: 14, lineHeight: 20 }}>Office: {r.decisionNote}</Text> : null}
                  </View>
                ))}
              </Card>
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
            <View>
              <FieldLabel first>Apply to</FieldLabel>
              <Card style={{ paddingVertical: space.xs }}>
                {[{ id: "", label: "Whole job", total: gross }, ...items.map((it) => ({ id: it.id, label: parseJobLine(it).title, total: lineGross(it) }))].map((opt, i) => {
                  const active = scopeItemId === opt.id;
                  return (
                    <PressableScale
                      key={opt.id || "job"}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      onPress={() => {
                        void haptic.select();
                        setScopeItemId(opt.id);
                      }}
                      style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm, borderTopWidth: i ? 1 : 0, borderTopColor: colors.divider }}
                    >
                      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: active ? 7 : 1.5, borderColor: active ? colors.focus : colors.textDim }} />
                      <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, flex: 1, minWidth: 0 }}>{opt.label}</Text>
                      <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: "600", textAlign: "right", fontVariant: ["tabular-nums"] }}>{formatMoney(opt.total)}</Text>
                    </PressableScale>
                  );
                })}
              </Card>

              <FieldLabel>Discount</FieldLabel>
              <View style={{ flexDirection: "row", padding: space.xs, gap: space.xs, borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderSubtle, backgroundColor: colors.surface, marginBottom: space.md }}>
                {(["amount", "percent"] as DiscountType[]).map((t) => (
                  <PressableScale
                    key={t}
                    accessibilityRole="button"
                    accessibilityState={{ selected: discountType === t }}
                    onPress={() => {
                      void haptic.select();
                      setDiscountType(t);
                    }}
                    style={{ flex: 1, minHeight: tapMin, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, backgroundColor: discountType === t ? colors.border : "transparent" }}
                  >
                    <Text style={{ color: discountType === t ? colors.text : colors.textMuted, fontSize: 15, lineHeight: 21, fontWeight: "600" }}>{t === "amount" ? "Fixed (PKR)" : "Percent (%)"}</Text>
                  </PressableScale>
                ))}
              </View>
              <TextField
                accessibilityLabel={discountType === "percent" ? "Discount in percent" : "Discount in PKR"}
                value={value}
                onChangeText={setValue}
                keyboardType="decimal-pad"
                placeholder={discountType === "percent" ? "e.g. 10" : "e.g. 500"}
                placeholderTextColor={colors.placeholder}
                error={limitError || undefined}
              />

              <FieldLabel>Reason</FieldLabel>
              <TextField
                accessibilityLabel="Reason"
                value={reason}
                onChangeText={setReason}
                placeholder="e.g. customer loyalty, minor delay"
                placeholderTextColor={colors.placeholder}
                multiline
                style={{ minHeight: 80, textAlignVertical: "top" }}
              />

              <Button
                title="Send request"
                loading={mutation.isPending}
                style={{ marginTop: layout.rowPadding }}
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
