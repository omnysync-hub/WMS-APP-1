import { memo, useMemo, useState } from "react";
import { Image, Modal, RefreshControl, ScrollView, Text, View } from "react-native";
import { SyncStatusBanner } from "@/components/ui/SyncStatusBanner";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { LoadingCards } from "@/components/ui/Skeleton";
import { PressableScale } from "@/components/ui/PressableScale";
import { Redirect, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Coins, Plus, Receipt, X } from "lucide-react-native";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { Button } from "@/components/ui/Button";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { fetchExpenseOverview } from "@/services/jobsService";
import { useAuthStore } from "@/store/authStore";
import { asStr } from "@/lib/coerce";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { colors, radius, space, tapMin, type, layout, icon, motion } from "@/constants/theme";

function money(value: number) {
  return `PKR ${Number(value || 0).toLocaleString()}`;
}

type ClaimGroup = {
  id: string;
  amount: number;
  note: string;
  category: string;
  source?: string | null;
  createdAt?: string | null;
  receiptUrl?: string | null;
  receiptUrls: string[];
  jobNumbers: string[];
  pending: boolean;
  isCommission: boolean;
  paidToDate: number;
  partiallyPaid: boolean;
};

/**
 * Hardening B12: memoised claim row — the screen re-renders on every
 * refetch and viewer-state change; rows used to rebuild (including a
 * full-res receipt <Image> decode) every time.
 */
const ClaimRow = memo(function ClaimRow({
  expense,
  onViewReceipts,
}: {
  expense: ClaimGroup;
  onViewReceipts: (urls: string[]) => void;
}) {
  return (
    <Card style={{ marginBottom: layout.stack, flexDirection: "row", alignItems: "center", gap: space.md, padding: layout.rowPadding }}>
      {expense.receiptUrl ? (
        <PressableScale
          onPress={() => onViewReceipts(expense.receiptUrls.length ? expense.receiptUrls : [expense.receiptUrl!])}
          accessibilityLabel={`View ${expense.receiptUrls.length} receipt photo${expense.receiptUrls.length === 1 ? "" : "s"}`}
          style={{ position: "relative" }}
        >
          <Image source={{ uri: expense.receiptUrl }} style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.surfaceElevated }} resizeMode="cover" />
          {expense.receiptUrls.length > 1 ? (
            <View style={{ position: "absolute", right: -4, bottom: -4, backgroundColor: colors.primary, borderRadius: 9, minWidth: 18, height: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}>
              <Text style={{ color: "#fff", fontSize: 12.5, lineHeight: 17, fontWeight: "900" }}>{expense.receiptUrls.length}</Text>
            </View>
          ) : null}
        </PressableScale>
      ) : (
        <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.surfaceElevated, alignItems: "center", justifyContent: "center" }}><Receipt size={icon.row} strokeWidth={icon.stroke} color={colors.primary} /></View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: colors.text, fontWeight: "800", fontSize: 15, lineHeight: 20 }}>{expense.category} · {expense.note}</Text><Text style={{ color: colors.textDim, fontSize: 13, marginTop: 3 }}>{expense.jobNumbers.length > 0 ? `${expense.jobNumbers.length} ${expense.jobNumbers.length === 1 ? "job" : "jobs"}` : "no job"} · {expense.partiallyPaid ? `partially paid · ${money(expense.paidToDate)} paid · ${money(Math.max(0, expense.amount - expense.paidToDate))} remaining` : expense.pending ? "pending" : "paid"}</Text></View>
      <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontWeight: "900", fontSize: 15, lineHeight: 20, textAlign: "right", fontVariant: ["tabular-nums"] }}>{money(expense.amount)}</Text>
    </Card>
  );
});

function ExpensesScreen() {
  const router = useRouter();
  // Receipt viewer: the full photo set of one expense + which photo is shown.
  const [viewingReceipts, setViewingReceipts] = useState<string[] | null>(null);
  const [viewingIndex, setViewingIndex] = useState(0);
  const viewingReceipt = viewingReceipts?.[viewingIndex] ?? null;
  const employee = useAuthStore((s) => s.employee);
  const isTechnician = employee?.role === "technician";
  const query = useQuery({
    queryKey: ["expenses", employee?.id],
    enabled: !!employee?.id && isTechnician,
    queryFn: () => fetchExpenseOverview(employee!.id),
    retry: false,
  });
  const data = useMemo(() => {
    const jobs = query.data?.jobs ?? [];
    const jobClaims = jobs.flatMap((job) => (job.expenseClaims ?? []).map((claim) => ({ ...claim, jobId: job.id as string | null, jobNumber: job.jobNumber as string | null })));
    // Unallocated claims (auto food/petrol for a day with no job) arrive
    // flat from the ERP — they belong to no job, so they join the same
    // grouping with no job number attached.
    const unallocatedClaims = (query.data?.unallocatedClaims ?? []).map((claim) => ({ ...claim, jobId: null as string | null, jobNumber: null as string | null }));
    const claims = [...jobClaims, ...unallocatedClaims];
    const groups = new Map<string, {
      id: string;
      amount: number;
      note: string;
      category: string;
      source?: string | null;
      createdAt?: string | null;
      receiptUrl?: string | null;
      receiptUrls: string[];
      jobNumbers: string[];
      pending: boolean;
      isCommission: boolean;
      // Partial payments (ERP instalment model, 2026-12-02): how much of
      // this group has actually been paid out so far. A claim paid in
      // part carries status "partially_paid" + paidAmount on the SAME
      // row — the remainder is still owed to the technician.
      paidToDate: number;
      partiallyPaid: boolean;
    }>();
    // What has actually reached the technician for one claim row.
    // Hardening A6: status/note are coerced through asStr — a non-string
    // status from the ERP (number/null object) crashed .toLowerCase().
    const statusOf = (claim: any) => asStr(claim?.status ?? "pending").toLowerCase();
    const paidForClaim = (claim: any) => {
      const status = statusOf(claim);
      if (status === "paid") return Number(claim.amount || 0);
      if (status === "partially_paid") return Number(claim.paidAmount || 0);
      return 0;
    };
    for (const claim of claims) {
      const id = claim.allocationGroupId || claim.id;
      const existing = groups.get(id);
      // Commission claims (auto per-job commission + manual commission
      // claims) are NOT expenses — the client wants them in their own
      // section (feedback 2026-12-02), mirroring the ERP split. Grouping
      // key: the claim category / source, same as the ERP.
      const isCommission = claim.category === "Commission" || claim.source === "auto_commission";
      // Auto claims (attendance food / meter petrol / job commission) are
      // labelled as such; the Fuel category is shown as "Petrol" to match
      // the client's words.
      const category =
        claim.source === "auto_food"
          ? "Food (auto)"
          : claim.source === "auto_petrol"
            ? "Petrol (auto)"
            : claim.source === "auto_commission"
              ? "Commission (auto)"
              : claim.category || asStr(claim.note).match(/^\[([^\]]+)\]/)?.[1] || "Expense";
      const note = claim.category ? (claim.note || `${category} expense`) : (asStr(claim.note) || "Field expense").replace(/^\[[^\]]+\]\s*/, "");
      // Every allocation of one expense carries the same receipt set, and a
      // claim may only expose the primary via receiptUrl — merge + dedupe
      // both fields so history shows ALL photos, not just the first.
      const claimPhotos = [
        ...((claim.receiptUrls ?? []).filter(Boolean) as string[]),
        ...(claim.receiptUrl ? [claim.receiptUrl] : []),
      ];
      if (existing) {
        existing.amount += Number(claim.amount || 0);
        existing.paidToDate += paidForClaim(claim);
        existing.partiallyPaid ||= statusOf(claim) === "partially_paid";
        existing.isCommission ||= isCommission;
        if (claim.jobNumber) existing.jobNumbers.push(claim.jobNumber);
        existing.pending ||= statusOf(claim) !== "paid";
        for (const photo of claimPhotos) {
          if (!existing.receiptUrls.includes(photo)) existing.receiptUrls.push(photo);
        }
        existing.receiptUrl = existing.receiptUrls[0] ?? null;
      } else {
        const receiptUrls = [...new Set(claimPhotos)];
        groups.set(id, {
          id,
          amount: Number(claim.amount || 0),
          note,
          category,
          source: claim.source ?? null,
          createdAt: claim.createdAt,
          receiptUrl: receiptUrls[0] ?? null,
          receiptUrls,
          jobNumbers: claim.jobNumber ? [claim.jobNumber] : [],
          pending: statusOf(claim) !== "paid",
          isCommission,
          paidToDate: paidForClaim(claim),
          partiallyPaid: statusOf(claim) === "partially_paid",
        });
      }
    }
    const all = [...groups.values()].sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
    const expenses = all.filter((g) => !g.isCommission);
    const commissions = all.filter((g) => g.isCommission);
    return {
      expenses,
      commissions,
      total: expenses.reduce((sum, expense) => sum + expense.amount, 0),
      // Pending = what is still OWED (total − already paid out), so a
      // partially paid claim counts only its remaining balance.
      pending: expenses.reduce((sum, expense) => sum + Math.max(0, expense.amount - expense.paidToDate), 0),
      commissionTotal: commissions.reduce((sum, c) => sum + c.amount, 0),
      commissionPending: commissions.reduce((sum, c) => sum + Math.max(0, c.amount - c.paidToDate), 0),
    };
  }, [query.data]);

  if (employee && !isTechnician) return <Redirect href="/(tabs)/attendance" />;

  const renderClaimRow = (expense: ClaimGroup) => (
    <ClaimRow
      key={expense.id}
      expense={expense}
      onViewReceipts={(urls) => {
        setViewingReceipts(urls);
        setViewingIndex(0);
      }}
    />
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
      refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => query.refetch()} tintColor={colors.focus} colors={[colors.focus]} progressBackgroundColor={colors.surfaceElevated} />}
    >
      <ScreenHeader title="Expenses" subtitle="Record field costs separately from your jobs." />
      <SyncStatusBanner />
      {query.isLoading ? <LoadingCards label="Loading expenses…" count={3} /> : query.isError ? (
        <View style={{ marginTop: space.lg }}>
          <InlineBanner
            title="Couldn't load expenses"
            detail="Your totals and expense history are temporarily unavailable."
            tone="error"
          />
          <Button title="Try again" onPress={() => void query.refetch()} />
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", gap: space.md }}>
            <Card style={{ flex: 1, minWidth: 0 }}><Text style={{ color: colors.textDim, ...type.caption }}>Expenses submitted</Text><Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontWeight: "900", fontSize: 19, lineHeight: 25, marginTop: 6, fontVariant: ["tabular-nums"] }}>{money(data.total)}</Text></Card>
            <Card entranceDelay={motion.stagger} style={{ flex: 1, minWidth: 0 }}><Text style={{ color: colors.textDim, ...type.caption }}>Expenses pending</Text><Text maxFontSizeMultiplier={1.25} style={{ color: colors.high, fontWeight: "900", fontSize: 19, lineHeight: 25, marginTop: 6, fontVariant: ["tabular-nums"] }}>{money(data.pending)}</Text></Card>
          </View>

          <SectionHeader title="Record an expense" subtitle="Enter it once. The app divides it equally across the jobs you handled that day." />
          <Button title="Add expense" icon={<Plus size={icon.control} color={colors.onPrimary} strokeWidth={2.6} />} onPress={() => router.push("/expenses/new")} />

          <SectionHeader title="Recent expenses" />
          {data.expenses.length === 0 ? <EmptyState icon={<Receipt size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />} title="No expenses yet" message="Your submitted field costs will appear here." /> : data.expenses.slice(0, 20).map(renderClaimRow)}

          <SectionHeader title="Commission" subtitle={`Earned per completed job — separate from expenses. Total ${money(data.commissionTotal)} · Pending ${money(data.commissionPending)}`} />
          {data.commissions.length === 0 ? <EmptyState icon={<Coins size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />} title="No commission yet" message="Commission you earn on completed jobs will appear here." /> : data.commissions.slice(0, 20).map(renderClaimRow)}
        </>
      )}
      <Modal visible={!!viewingReceipt} transparent animationType="fade" onRequestClose={() => setViewingReceipts(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.92)", justifyContent: "center", padding: layout.screen }}>
          <PressableScale
            onPress={() => setViewingReceipts(null)}
            accessibilityLabel="Close receipt photo"
            style={{ alignSelf: "flex-end", minHeight: tapMin, minWidth: tapMin, alignItems: "center", justifyContent: "center" }}
          >
            <X size={24} strokeWidth={2.4} color="#fff" />
          </PressableScale>
          {viewingReceipt ? (
            <Image source={{ uri: viewingReceipt }} style={{ flex: 1 }} resizeMode="contain" />
          ) : null}
          {viewingReceipts && viewingReceipts.length > 1 ? (
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: space.md }}>
              <PressableScale
                onPress={() => setViewingIndex((i) => (i - 1 + viewingReceipts.length) % viewingReceipts.length)}
                accessibilityLabel="Previous receipt photo"
                style={{ minHeight: tapMin, justifyContent: "center", paddingHorizontal: space.md }}
              >
                <Text style={{ color: "#fff", fontWeight: "800" }}>‹ Prev</Text>
              </PressableScale>
              <Text style={{ color: "#fff", fontWeight: "700" }}>{viewingIndex + 1} / {viewingReceipts.length}</Text>
              <PressableScale
                onPress={() => setViewingIndex((i) => (i + 1) % viewingReceipts.length)}
                accessibilityLabel="Next receipt photo"
                style={{ minHeight: tapMin, justifyContent: "center", paddingHorizontal: space.md }}
              >
                <Text style={{ color: "#fff", fontWeight: "800" }}>Next ›</Text>
              </PressableScale>
            </View>
          ) : null}
        </View>
      </Modal>
    </ScrollView>
  );
}


export default withErrorBoundary(ExpensesScreen, "the expenses list");
