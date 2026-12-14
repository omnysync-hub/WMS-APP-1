import { memo, useMemo, useRef, useState } from "react";
import {
  Alert,
  ScrollView,
  Text,
  View,
} from "react-native";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingCards } from "@/components/ui/Skeleton";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Trash2, Wrench } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { addJobServices, fetchJob, fetchWarehouseProducts, isQueuedOfflineResult, isServiceProduct, newIdempotencyKey } from "@/services/jobsService";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { useAuthStore } from "@/store/authStore";
import {  colors, radius, space, tapMin, type, input as inputToken, layout, icon, motion } from "@/constants/theme";
import { formatMoney } from "@/lib/jobLineFormat";
import { toast } from "@/store/toastStore";
import { haptic } from "@/lib/haptics";

type Row = {
  key: string;
  description: string;
  unitRate: string;
  quantity: string;
  catalogId?: string;
};

function emptyRow(): Row {
  return {
    key: `s-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    description: "",
    unitRate: "",
    quantity: "1",
  };
}

type CatalogService = {
  id: string;
  name: string;
  sku?: string;
  unitPrice?: number;
};

/**
 * Hardening B12: memoised catalogue row. The list itself stays a map —
 * it lives inside the form's ScrollView, where a nested FlatList would
 * fight the outer scroll; the win here is O(1) selection lookup (Sets
 * built once per rows change, instead of a rows.some() scan per row)
 * and rows that only re-render when their own selection flips.
 */
const CatalogServiceRow = memo(function CatalogServiceRow({
  p,
  isSelected,
  onToggle,
}: {
  p: CatalogService;
  isSelected: boolean;
  onToggle: (p: CatalogService) => void;
}) {
  return (
    <PressableScale
      accessibilityRole="checkbox"
      accessibilityState={{ checked: isSelected }}
      accessibilityLabel={`${p.name}${isSelected ? ", selected" : ""}`}
      onPress={() => onToggle(p)}
      style={{
        padding: layout.rowPadding,
        borderRadius: radius.lg,
        gap: space.sm,
        borderWidth: 1.5,
        borderColor: isSelected ? colors.primary : colors.border,
        backgroundColor: isSelected ? "rgba(34, 197, 94, 0.08)" : colors.surface,
        minHeight: tapMin,
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, flex: 1, minWidth: 0 }}>
        <Wrench size={icon.row} strokeWidth={icon.stroke} color={isSelected ? colors.focus : colors.textDim} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15, lineHeight: 21 }}>
            {p.name}
          </Text>
          <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>
            {p.sku ? `${p.sku} · ` : ""}
            {formatMoney(p.unitPrice)}
          </Text>
        </View>
      </View>
      <View
        style={{
          minHeight: 36,
          justifyContent: "center",
          paddingHorizontal: space.md,
          paddingVertical: space.sm,
          borderRadius: radius.full,
          flexShrink: 0,
          backgroundColor: isSelected ? colors.primary : colors.surfaceElevated,
        }}
      >
        <Text
          style={{
            color: isSelected ? "#FFFFFF" : colors.focus,
            fontWeight: "700",
            fontSize: 13,
          }}
        >
          {isSelected ? "Selected ✓" : "+ Add"}
        </Text>
      </View>
    </PressableScale>
  );
});

export default function AddServicesModal() {
  const { jobId, jobNumber } = useLocalSearchParams<{
    jobId: string;
    jobNumber?: string;
  }>();
  const router = useRouter();
  const qc = useQueryClient();
  const employee = useAuthStore((s) => s.employee);
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState("");

  const jobQuery = useQuery({
    queryKey: ["job", jobId],
    enabled: Boolean(jobId),
    queryFn: () => fetchJob(jobId!),
  });

  // Audit P6: shared ["warehouse-products"] catalogue query (same key as
  // complete-modal and inventory-request); the services-only slice is the
  // isServiceProduct filter below.
  const catalogQuery = useQuery({
    queryKey: ["warehouse-products"],
    queryFn: fetchWarehouseProducts,
  });

  // Strictly filter to ensure ONLY services are in catalog
  const catalog = useMemo(() => {
    return (catalogQuery.data ?? []).filter(isServiceProduct);
  }, [catalogQuery.data]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (p) =>
        (p.name || "").toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q)
    );
  }, [catalog, search]);

  // Hardening B12: selection lookup Sets — built once per rows change
  // instead of a rows.some() scan inside every row's render.
  const selectedCatalogIds = useMemo(
    () => new Set(rows.map((r) => r.catalogId).filter(Boolean) as string[]),
    [rows]
  );
  const selectedNames = useMemo(
    () => new Set(rows.map((r) => r.description.trim().toLowerCase())),
    [rows]
  );

  const total = useMemo(
    () =>
      rows.reduce((sum, r) => {
        const rate = Math.max(0, Number(r.unitRate) || 0);
        const qty = Number(r.quantity);
        return sum + rate * (Number.isFinite(qty) && qty > 0 ? qty : 0);
      }, 0),
    [rows]
  );

  // Hardening C7: one idempotency key per submit session — retries of
  // the same save reuse it (the offline queue dedupes on it too).
  const submitKeyRef = useRef<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!jobId) throw new Error("Missing job");
      // Quantity is mandatory and must be > 0 (decimals allowed) — the old
      // code silently rewrote an empty/zero quantity to 1, so services were
      // saved with a quantity the technician never entered (the ERP now
      // rejects missing quantities outright).
      const services: Array<{ description: string; quantity: number; unitRate: number }> = [];
      for (const r of rows) {
        const description = r.description.trim();
        if (!description) continue;
        const quantity = Number(r.quantity);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new Error(
            `Quantity is required and must be greater than 0 for “${description}”.`
          );
        }
        services.push({
          description,
          quantity,
          unitRate: Math.max(0, Number(r.unitRate) || 0),
        });
      }
      if (!services.length) throw new Error("Select or add at least one service");
      if (!submitKeyRef.current) submitKeyRef.current = newIdempotencyKey("addsvc");
      return addJobServices(jobId, services, employee?.name ?? "Technician", submitKeyRef.current);
    },
    onSuccess: (result) => {
      const count = rows.filter((r) => r.description.trim()).length;
      qc.invalidateQueries({ queryKey: ["job", jobId] });
      qc.invalidateQueries({ queryKey: ["jobs"] });
      // Hardening C6: queued ≠ added — be honest about it.
      if (isQueuedOfflineResult(result)) {
        toast("Services queued on this phone — not sent yet. They'll send when you're back online.", "error");
      } else {
        submitKeyRef.current = null;
        toast(
          count <= 1 ? "Service added to job" : `${count} services added to job`,
          "success"
        );
      }
      router.back();
    },
    onError: (e: Error) => {
      // One message only (QA D5): the modal must be acknowledged;
      // a toast with the same text behind it was duplicate feedback.
      Alert.alert("Couldn't add services", e.message);
    },
  });

  function updateRow(key: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function toggleService(p: { id: string; name: string; unitPrice?: number }) {
    void haptic.select();
    setRows((prev) => {
      const existing = prev.find(
        (r) => r.catalogId === p.id || r.description.trim().toLowerCase() === p.name.trim().toLowerCase()
      );
      if (existing) {
        // Toggle off if already selected
        return prev.filter((r) => r.key !== existing.key);
      }
      return [
        ...prev,
        {
          key: `cat-${p.id}`,
          description: p.name,
          unitRate: String(p.unitPrice ?? 0),
          quantity: "1",
          catalogId: p.id,
        },
      ];
    });
  }

  function updateQty(key: string, delta: number) {
    void haptic.select();
    setRows((prev) =>
      prev
        .map((r) => {
          if (r.key !== key) return r;
          const curr = Math.max(1, Number(r.quantity) || 1);
          const next = curr + delta;
          if (next <= 0) return null;
          return { ...r, quantity: String(next) };
        })
        .filter((r): r is Row => r !== null)
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
      keyboardShouldPersistTaps="handled"
    >
      <ScreenHeader
        title="Add services"
        subtitle={`Job ${jobNumber || jobId} — select billable services`}
      />

      {jobQuery.isLoading ? (
        <LoadingCards label="Loading job…" count={2} />
      ) : jobQuery.data?.status !== "InProgress" ? (
        <View style={{ gap: space.md, marginTop: space.md }}>
          <InlineBanner
            title="Job not started"
            detail="Services and labor can only be added after starting the job on site (In Progress)."
            tone="warn"
          />
          <Button title="Go back" variant="secondary" onPress={() => router.back()} />
        </View>
      ) : (
        <>
          {/* Service Search Bar */}
          <Text style={{ color: colors.textDim, marginBottom: space.sm, ...type.label }}>
            SELECT SERVICES ({catalog.length} AVAILABLE)
          </Text>
          <TextField
            value={search}
            onChangeText={setSearch}
            placeholder="Search service name (e.g. Jet Wash, Leak Test)..."
            placeholderTextColor={colors.placeholder}
            autoCorrect={false}
            style={[field, { marginBottom: space.md }]}
          />

          {/* Catalog Services Selection List */}
          {catalogQuery.isLoading ? (
            <LoadingCards label="Loading services…" count={2} />
          ) : filteredCatalog.length > 0 ? (
            <View style={{ gap: layout.stack, marginBottom: space.lg }}>
              {filteredCatalog.map((p) => (
                <CatalogServiceRow
                  key={p.id}
                  p={p}
                  isSelected={
                    selectedCatalogIds.has(p.id) ||
                    selectedNames.has(p.name.trim().toLowerCase())
                  }
                  onToggle={toggleService}
                />
              ))}
            </View>
          ) : catalogQuery.isError ? (
            <>
              <InlineBanner title="Couldn't load services" detail="Check your connection, then try again. You can still add a custom service below." tone="error" />
              <Button title="Try again" variant="secondary" onPress={() => void catalogQuery.refetch()} style={{ marginBottom: space.lg }} />
            </>
          ) : (
            <EmptyState
              icon={<Wrench size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />}
              title="No services match"
              message={search ? `Nothing matches “${search}”. Try a shorter search, or add a custom service below.` : "No services are available yet. Add a custom service below."}
            />
          )}

          {/* Selected Services Section */}
          <Text style={{ color: colors.textDim, marginBottom: space.sm, ...type.label }}>
            SERVICES TO ADD ({rows.length})
          </Text>

          {rows.length === 0 ? (
            <View
              style={{
                padding: space.lg,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surface,
                alignItems: "center",
                marginBottom: space.lg,
              }}
            >
              <Text style={{ color: colors.textDim, fontSize: 14 }}>
                Tap &ldquo;+ Add&rdquo; on any service above to include it in this job.
              </Text>
            </View>
          ) : (
            rows.map((row, idx) => (
              <Card
                key={row.key}
                entranceDelay={Math.min(idx, 5) * motion.stagger}
                style={{ marginBottom: layout.stack, gap: space.sm }}
              >
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text style={{ color: colors.text, fontWeight: "800" }}>Service {idx + 1}</Text>
                  <PressableScale
                    onPress={() => {
                      void haptic.select();
                      setRows((prev) => prev.filter((r) => r.key !== row.key));
                    }}
                    accessibilityLabel={`Remove service ${idx + 1}`}
                    style={{ minHeight: tapMin, minWidth: tapMin, justifyContent: "center", alignItems: "center" }}
                  >
                    <Trash2 size={icon.control} strokeWidth={icon.stroke} color={colors.danger} />
                  </PressableScale>
                </View>
                <TextField
                  value={row.description}
                  onChangeText={(t) => updateRow(row.key, { description: t })}
                  placeholder="Service name"
                  placeholderTextColor={colors.placeholder}
                  style={field}
                />
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
                  <View style={{ flexGrow: 1, flexBasis: 130 }}>
                    <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 17, fontWeight: "700", marginBottom: 4 }}>
                      Price (PKR)
                    </Text>
                    <TextField
                      value={row.unitRate}
                      onChangeText={(t) => updateRow(row.key, { unitRate: t.replace(/[^\d.]/g, "") })}
                      keyboardType="decimal-pad"
                      placeholder="0"
                      placeholderTextColor={colors.placeholder}
                      style={field}
                    />
                  </View>

                  <View style={{ flexGrow: 1, flexBasis: 150, maxWidth: 190 }}>
                    <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 17, fontWeight: "700", marginBottom: 4 }}>
                      Quantity
                    </Text>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        backgroundColor: colors.surfaceElevated,
                        borderRadius: radius.md,
                        borderWidth: 1,
                        borderColor: colors.border,
                        minHeight: 54,
                      }}
                    >
                      <PressableScale
                        onPress={() => updateQty(row.key, -1)}
                        style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}
                      >
                        <Text style={{ color: colors.text, fontSize: 18, fontWeight: "800" }}>-</Text>
                      </PressableScale>
                      <Text
                        style={{
                          flex: 1,
                          color: colors.text,
                          fontWeight: "800",
                          fontSize: 15,
                          textAlign: "center",
                        }}
                      >
                        {row.quantity}
                      </Text>
                      <PressableScale
                        onPress={() => updateQty(row.key, 1)}
                        style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}
                      >
                        <Text style={{ color: colors.text, fontSize: 18, fontWeight: "800" }}>+</Text>
                      </PressableScale>
                    </View>
                  </View>
                </View>

                <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                  {Number(row.quantity) > 0 ? Number(row.quantity) : "—"} unit(s) ·{" "}
                  {formatMoney(
                    (Math.max(0, Number(row.unitRate) || 0)) *
                      (Number(row.quantity) > 0 ? Number(row.quantity) : 0)
                  )}
                </Text>
              </Card>
            ))
          )}

          <Button
            title="Custom service"
            variant="secondary"
            size="md"
            icon={<Plus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />}
            onPress={() => {
              void haptic.press();
              setRows((prev) => [...prev, emptyRow()]);
            }}
            style={{ marginBottom: space.lg }}
          />

          <Text style={{ color: colors.textMuted, marginBottom: space.sm, ...type.subtitle }}>
            {rows.filter((r) => r.description.trim()).length} service(s) ready · Total {formatMoney(total)}
          </Text>

          <Button
            title="Save services to job"
            loading={mutation.isPending}
            disabled={!rows.some((r) => r.description.trim())}
            onPress={() => mutation.mutate()}
          />
        </>
      )}
    </ScrollView>
  );
}

const field = inputToken;
