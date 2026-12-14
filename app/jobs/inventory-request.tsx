import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  ScrollView,
  Text,
  View,
} from "react-native";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingCards } from "@/components/ui/Skeleton";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Minus, Package, Plus, Search, Trash2, X } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { CallStorekeeperButton } from "@/components/job/CallStorekeeperButton";
import {
  fetchJob,
  fetchWarehouseProducts,
  isPhysicalInventoryProduct,
  newIdempotencyKey,
  requestJobInventory,
} from "@/services/jobsService";
import { useAuthStore } from "@/store/authStore";
import {  colors, radius, space, tapMin, type, input as inputToken, layout, icon, motion } from "@/constants/theme";
import { formatMoney } from "@/lib/jobLineFormat";
import { toast } from "@/store/toastStore";
import { haptic } from "@/lib/haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Line = {
  key: string;
  label: string;
  qty: string;
};

type CatalogProduct = {
  id: string;
  name: string;
  sku?: string;
  stockQuantity?: number;
  unit?: string;
  unitPrice?: number;
  isService?: boolean;
};

/**
 * Hardening B9: memoised catalogue row + stable renderItem — the inline
 * row used to rebuild on every keystroke of the search box and every
 * selection toggle, re-rendering the whole 238-product list on the
 * weakest GPUs. (No getItemLayout: names wrap to two lines, so row
 * heights are not fixed and a wrong layout map would cause overlap.)
 */
const CatalogRow = memo(function CatalogRow({
  p,
  on,
  onToggle,
}: {
  p: CatalogProduct;
  on: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <PressableScale
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${p.name}${p.sku ? `, SKU ${p.sku}` : ""}`}
      onPress={() => onToggle(p.id)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        paddingVertical: space.md,
        paddingHorizontal: layout.rowPadding,
        borderRadius: radius.md,
        backgroundColor: on ? colors.primaryMuted : colors.surface,
        borderWidth: 1,
        borderColor: on ? colors.primary : colors.border,
        marginBottom: layout.stack,
        minHeight: 60,
      }}
    >
      <View
        style={{
          width: 28,
          height: 28,
          borderRadius: radius.sm,
          flexShrink: 0,
          borderWidth: 2,
          borderColor: on ? colors.text : colors.border,
          backgroundColor: on ? colors.primary : "transparent",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {on ? <Check size={icon.inline} color="#fff" strokeWidth={3} /> : null}
      </View>

      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15, lineHeight: 21 }}>
          {p.name}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.xs, flexWrap: "wrap" }}>
          {p.sku ? (
            <Text style={{ color: colors.textDim, fontSize: 13 }}>
              SKU: {p.sku}
            </Text>
          ) : null}
          {p.unitPrice != null ? (
            <Text style={{ color: colors.focus, fontSize: 13, fontWeight: "700" }}>
              {formatMoney(p.unitPrice)}{p.unit ? ` / ${p.unit}` : ""}
            </Text>
          ) : null}
          {p.stockQuantity != null ? (
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              · Stock: {p.stockQuantity} {p.unit || "units"}
            </Text>
          ) : null}
        </View>
      </View>
    </PressableScale>
  );
});

export default function InventoryRequestModal() {
  const insets = useSafeAreaInsets();
  const { jobId, jobNumber } = useLocalSearchParams<{
    jobId: string;
    jobNumber?: string;
  }>();
  const router = useRouter();
  const qc = useQueryClient();
  const employee = useAuthStore((s) => s.employee);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // Audit P6: shared ["warehouse-products"] catalogue query (same key as
  // complete-modal and add-services); the physical-only slice is the
  // isPhysicalInventoryProduct filter below.
  const productsQuery = useQuery({
    queryKey: ["warehouse-products"],
    queryFn: fetchWarehouseProducts,
  });

  // Store/material requests open only once the job has started — the ERP
  // route enforces the same rule; this blocks direct navigation here too.
  const jobQuery = useQuery({
    queryKey: ["job", jobId],
    enabled: Boolean(jobId),
    queryFn: () => fetchJob(jobId!),
  });
  const jobStarted =
    jobQuery.data != null &&
    ["InProgress", "Paused"].includes(String(jobQuery.data.status));

  const products = useMemo(() => {
    return (productsQuery.data ?? []).filter(isPhysicalInventoryProduct);
  }, [productsQuery.data]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => {
      const name = (p.name || "").toLowerCase();
      const sku = (p.sku || "").toLowerCase();
      return name.includes(q) || sku.includes(q);
    });
  }, [products, search]);

  const selectedProducts = useMemo(() => {
    return products.filter((p) => selected[p.id] != null);
  }, [products, selected]);

  const lines = useMemo(() => {
    return selectedProducts.map((p) => ({
      key: p.id,
      label: `${p.name}${p.sku ? ` (${p.sku})` : ""}${p.unit ? ` [${p.unit}]` : ""}`,
      // No silent default: a cleared quantity stays empty here and is
      // blocked below — it used to fall back to "1" and send a quantity
      // the technician never entered.
      qty: selected[p.id] ?? "",
    }));
  }, [selectedProducts, selected]);

  const invalidQtyLine = lines.find((l) => {
    const q = parseFloat(l.qty);
    return !Number.isFinite(q) || q <= 0;
  });

  // Audit F1: this submit fans out into one POST per line. If line 2
  // fails after line 1 succeeded, a naive retry re-POSTs line 1 and the
  // store queue gets it twice. Two defences, both session-scoped:
  // (a) a per-line Idempotency-Key (signature → key, minted once per
  // screen session) the ERP dedupes on (C1/E1);
  // (b) a sent-lines set — lines already accepted this session are
  // skipped on retry even where the server doesn't honour the key yet.
  const lineKeysRef = useRef<Map<string, string>>(new Map());
  const sentLinesRef = useRef<Set<string>>(new Set());
  const sentResultsRef = useRef<unknown[]>([]);
  const keyForLine = (signature: string) => {
    let key = lineKeysRef.current.get(signature);
    if (!key) {
      key = newIdempotencyKey("invreq");
      lineKeysRef.current.set(signature, key);
    }
    return key;
  };

  const mutation = useMutation({
    mutationFn: async () => {
      if (!employee?.id || !jobId) throw new Error("Sign in again");
      if (lines.length === 0) throw new Error("Pick at least one part");

      for (const line of lines) {
        const qty = parseFloat(line.qty);
        if (isNaN(qty) || qty <= 0) {
          throw new Error(`Please enter a valid quantity greater than 0 for ${line.label}`);
        }
        const signature = `${jobId}:${line.key}:${qty}`;
        if (sentLinesRef.current.has(signature)) continue;
        const res = await requestJobInventory(
          jobId,
          {
            technicianId: employee.id,
            item: line.label,
            qtyRequested: qty,
            productId: line.key,
          },
          keyForLine(signature)
        );
        sentLinesRef.current.add(signature);
        sentResultsRef.current.push(res);
      }
      return sentResultsRef.current;
    },
    onSuccess: (results) => {
      const queued = results.some((r) => (r as { queued?: boolean })?.queued);
      qc.invalidateQueries({ queryKey: ["job", jobId] });
      // Hardening C6: a queued result is NOT "saved" — the ERP hasn't seen
      // it. Match the honest pattern from the fixed screens: error tone +
      // explicit "not sent yet" wording.
      toast(
        queued
          ? `${results.length} part request${results.length === 1 ? "" : "s"} queued on this phone — not sent yet. They'll send automatically when you're back online.`
          : `Sent ${results.length} part request${results.length === 1 ? "" : "s"}`,
        queued ? "error" : "success"
      );
      router.back();
    },
    onError: (e: Error) => {
      // One message only (QA D5): the modal must be acknowledged;
      // a toast with the same text behind it was duplicate feedback.
      Alert.alert("Couldn't send", e.message);
    },
  });

  function toggleProduct(id: string) {
    void haptic.select();
    setSelected((prev) => {
      if (prev[id] != null) {
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return { ...prev, [id]: "1" };
    });
  }

  function updateQty(id: string, delta: number) {
    void haptic.select();
    setSelected((prev) => {
      const cur = parseFloat(prev[id] || "1");
      const current = isNaN(cur) ? 1 : cur;
      let next: number;
      if (delta > 0) {
        const step = current < 1 ? 0.5 : 1;
        next = Math.round((current + step) * 100) / 100;
      } else {
        const step = current <= 1 ? 0.5 : 1;
        next = Math.max(0.1, Math.round((current - step) * 100) / 100);
      }
      return { ...prev, [id]: String(next) };
    });
  }

  function setQtyDirect(id: string, text: string) {
    let sanitized = text.replace(/[^0-9.]/g, "");
    const parts = sanitized.split(".");
    if (parts.length > 2) {
      sanitized = parts[0] + "." + parts.slice(1).join("");
    }
    setSelected((prev) => ({
      ...prev,
      [id]: sanitized,
    }));
  }

  function removeProduct(id: string) {
    void haptic.warn();
    setSelected((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  const renderCatalogItem = useCallback(
    ({ item: p }: { item: CatalogProduct }) => (
      <CatalogRow p={p} on={selected[p.id] != null} onToggle={toggleProduct} />
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected]
  );

  if (jobQuery.isLoading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.background,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <LoadingCards label="Loading parts…" count={3} />
      </View>
    );
  }

  if (!jobStarted) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, paddingHorizontal: layout.screen, paddingTop: layout.screenTop }}>
        <ScreenHeader
          title="Request inventory"
          subtitle={`Job ${jobNumber || jobId} — request stock from warehouse`}
        />
        <View style={{ gap: space.md, marginTop: space.md }}>
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700", lineHeight: 21 }}>
            {jobQuery.data
              ? "Materials open once the job starts"
              : "Couldn't load this job"}
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 19 }}>
            {jobQuery.data
              ? "This job hasn't started yet, so the store is closed for it. Start the job first, then come back to request materials."
              : "We couldn't confirm this job's status. Check your connection and try again."}
          </Text>
          <Button title="Back to job" onPress={() => router.back()} />
          {!jobQuery.data ? (
            <Button
              title="Try again"
              variant="secondary"
              onPress={() => void jobQuery.refetch()}
            />
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenHeader
          title="Request inventory"
          subtitle={`Job ${jobNumber || jobId} — request stock from warehouse`}
        />

        <CallStorekeeperButton style={{ marginBottom: space.md }} />

        {/* Dropdown Selector trigger */}
        <Text style={{ color: colors.textDim, marginBottom: space.sm, ...type.label }}>
          WAREHOUSE CATALOG
        </Text>

        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Open searchable inventory catalog dropdown"
          onPress={() => {
            void haptic.press();
            setIsDropdownOpen(true);
          }}
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: colors.surface,
            borderWidth: 1.5,
            borderColor: selectedProducts.length > 0 ? colors.primary : colors.border,
            borderRadius: radius.md,
            paddingHorizontal: space.md,
            paddingVertical: 14,
            minHeight: 54,
            marginBottom: space.lg,
            gap: space.md,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, flex: 1, minWidth: 0 }}>
            <Package size={icon.row} strokeWidth={icon.stroke} color={colors.focus} />
            <Text
              style={{
                color: selectedProducts.length > 0 ? colors.text : colors.textDim,
                fontSize: 15,
                fontWeight: selectedProducts.length > 0 ? "700" : "500",
                flex: 1,
              }}
              numberOfLines={2}
            >
              {selectedProducts.length > 0
                ? `${selectedProducts.length} part${selectedProducts.length === 1 ? "" : "s"} selected from store`
                : products.length > 0
                  ? `Choose parts from warehouse (${products.length} available)...`
                  : "Loading warehouse parts..."}
            </Text>
          </View>
          <ChevronDown size={icon.control} strokeWidth={icon.stroke} color={colors.textDim} />
        </PressableScale>

        {/* Selected Catalog Parts */}
        {selectedProducts.length > 0 && (
          <View style={{ marginBottom: space.lg, gap: space.sm }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ color: colors.textDim, ...type.label }}>
                PARTS TO REQUEST ({selectedProducts.length})
              </Text>
              <PressableScale
                onPress={() => setIsDropdownOpen(true)}
                style={{ minHeight: tapMin, justifyContent: "center", paddingHorizontal: space.sm }}
              >
                <Text style={{ color: colors.focus, fontWeight: "800", fontSize: 14 }}>
                  + Add more parts
                </Text>
              </PressableScale>
            </View>

            {selectedProducts.map((p) => {
              // Display the RAW state: the old `|| "1"` fallback masked a
              // cleared quantity back to "1" in the field while the state
              // stayed empty — the exact silent-default class removed in
              // the Dec-01 B7 sweep. A cleared field must LOOK cleared;
              // Send validation blocks it with a part-naming message.
              const qtyVal = selected[p.id] ?? "";
              return (
                <View
                  key={p.id}
                  style={{
                    backgroundColor: colors.surface,
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: colors.border,
                    padding: layout.rowPadding,
                    gap: space.sm,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <View style={{ flex: 1, minWidth: 0, marginRight: space.sm }}>
                      <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>
                        {p.name}
                      </Text>
                      {p.sku ? (
                        <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>
                          SKU: {p.sku}
                        </Text>
                      ) : null}
                      {p.unitPrice != null ? (
                        <Text style={{ color: colors.focus, fontSize: 13, fontWeight: "700", marginTop: 2 }}>
                          {formatMoney(p.unitPrice)}{p.unit ? ` / ${p.unit}` : ""}
                        </Text>
                      ) : null}
                      {p.stockQuantity != null ? (
                        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2 }}>
                          Warehouse Stock: {p.stockQuantity} {p.unit || "units"}
                        </Text>
                      ) : null}
                    </View>

                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${p.name}`}
                      onPress={() => removeProduct(p.id)}
                      style={{ width: tapMin, height: tapMin, alignItems: "center", justifyContent: "center" }}
                    >
                      <Trash2 size={icon.control} strokeWidth={icon.stroke} color={colors.danger} />
                    </PressableScale>
                  </View>

                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: space.sm,
                      backgroundColor: colors.surfaceElevated,
                      borderRadius: radius.md,
                      paddingHorizontal: space.md,
                      paddingVertical: space.sm,
                    }}
                  >
                    <Text style={{ color: colors.textDim, fontSize: 13, fontWeight: "600" }}>
                      Requested Quantity {p.unit ? `(${p.unit})` : ""}
                    </Text>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel="Decrease quantity"
                        onPress={() => updateQty(p.id, -1)}
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: radius.sm,
                          backgroundColor: colors.surface,
                          borderWidth: 1,
                          borderColor: colors.border,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Minus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
                      </PressableScale>

                      <TextField
                        value={qtyVal}
                        placeholder="Qty"
                        placeholderTextColor={colors.placeholder}
                        onChangeText={(t) => setQtyDirect(p.id, t)}
                        onBlur={() => {
                          // Do not silently rewrite an empty/zero quantity to
                          // 1 — the Send validation blocks it with a message
                          // naming the part instead.
                        }}
                        keyboardType="decimal-pad"
                        style={{
                          width: 64,
                          minHeight: tapMin,
                          backgroundColor: colors.surface,
                          color: colors.text,
                          borderRadius: radius.sm,
                          textAlign: "center",
                          fontWeight: "800",
                          fontSize: 14,
                          borderWidth: 1,
                          borderColor: colors.border,
                          paddingHorizontal: 4,
                          paddingVertical: 0,
                        }}
                      />

                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel="Increase quantity"
                        onPress={() => updateQty(p.id, 1)}
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: radius.sm,
                          backgroundColor: colors.surface,
                          borderWidth: 1,
                          borderColor: colors.border,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Plus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
                      </PressableScale>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}


        <View style={{ marginTop: space.xl, gap: space.sm }}>
          <Text
            style={{
              color: colors.textMuted,
              textAlign: "center",
              ...type.subtitle,
            }}
          >
            {lines.length === 0
              ? "Select parts using the dropdown above"
              : `${lines.length} part request${lines.length === 1 ? "" : "s"} ready to send`}
          </Text>

          <Button
            title={
              lines.length <= 1
                ? "Send to storekeeper"
                : `Send ${lines.length} parts to storekeeper`
            }
            loading={mutation.isPending}
            disabled={lines.length === 0 || Boolean(invalidQtyLine)}
            onPress={() => {
              if (invalidQtyLine) {
                void haptic.error();
                Alert.alert(
                  "Quantity required",
                  `Enter a quantity greater than 0 for ${invalidQtyLine.label}. Quantity is required for every requested part (decimals are allowed).`
                );
                return;
              }
              mutation.mutate();
            }}
          />
        </View>
      </ScrollView>

      {/* Accessible Searchable Dropdown Modal */}
      <Modal
        visible={isDropdownOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setIsDropdownOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          {/* Modal Header */}
          <View
            style={{
              paddingHorizontal: layout.screen,
              paddingTop: Math.max(insets.top, space.lg),
              gap: space.md,
              paddingBottom: space.md,
              borderBottomWidth: 1,
              borderBottomColor: colors.divider,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: "800" }}>
                Select warehouse parts
              </Text>
              <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>
                Search and tap parts to include in your request
              </Text>
            </View>

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Close parts selector"
              onPress={() => setIsDropdownOpen(false)}
              style={{
                width: 48,
                height: 48,
                borderRadius: radius.full,
                backgroundColor: colors.surfaceElevated,
                flexShrink: 0,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <X size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
            </PressableScale>
          </View>

          {/* Search Box */}
          <View style={{ paddingHorizontal: layout.screen, paddingTop: space.md, paddingBottom: space.sm }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                backgroundColor: colors.surface,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: colors.border,
                paddingHorizontal: space.md,
                gap: space.sm,
              }}
            >
              <Search size={icon.control} strokeWidth={icon.stroke} color={colors.textDim} />
              <TextField
                value={search}
                onChangeText={setSearch}
                placeholder="Search by part name or SKU…"
                placeholderTextColor={colors.placeholder}
                autoCorrect={false}
                autoCapitalize="none"
                style={{
                  flex: 1,
                  color: colors.text,
                  paddingHorizontal: 10,
                  paddingVertical: 12,
                  fontSize: 15,
                  minHeight: 52,
                }}
              />
              {search ? (
                <PressableScale onPress={() => setSearch("")} accessibilityLabel="Clear search"
                  style={{ width: tapMin, height: tapMin, alignItems: "center", justifyContent: "center" }}>
                  <X size={icon.control} strokeWidth={icon.stroke} color={colors.textDim} />
                </PressableScale>
              ) : null}
            </View>
          </View>

          {/* Catalog List */}
          {productsQuery.isLoading ? (
            <View style={{ flex: 1, paddingHorizontal: layout.screen, paddingTop: space.md }}>
              <LoadingCards label="Loading warehouse parts…" count={3} />
            </View>
          ) : productsQuery.isError ? (
            <View style={{ flex: 1, paddingHorizontal: layout.screen, paddingTop: space.md }}>
              <InlineBanner title="Couldn't load warehouse parts" detail="Check your connection, then try again." tone="error" />
              <Button title="Try again" onPress={() => void productsQuery.refetch()} />
            </View>
          ) : filteredProducts.length === 0 ? (
            <View style={{ flex: 1, paddingHorizontal: layout.screen }}>
              <EmptyState
                icon={<Package size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />}
                title="No parts match"
                message={search.trim() ? `Nothing matches “${search.trim()}”. Try a different name or SKU.` : "No warehouse parts are available yet."}
                actionTitle={search ? "Clear search" : undefined}
                onAction={search ? () => setSearch("") : undefined}
              />
            </View>
          ) : (
            <FlatList
              data={filteredProducts}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ paddingHorizontal: layout.screen, paddingBottom: 110 + insets.bottom }}
              keyboardShouldPersistTaps="handled"
              renderItem={renderCatalogItem}
              initialNumToRender={10}
              maxToRenderPerBatch={10}
              windowSize={7}
              removeClippedSubviews
            />
          )}

          {/* Modal Bottom Bar */}
          <View
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              backgroundColor: colors.surfaceElevated,
              borderTopWidth: 1,
              borderTopColor: colors.border,
              paddingHorizontal: layout.screen,
              paddingTop: space.md,
              paddingBottom: Math.max(insets.bottom, space.md),
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: space.md,
              flexWrap: "wrap",
            }}
          >
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>
              {selectedProducts.length} selected
            </Text>
            <Button
              title="Done selecting"
              size="md"
              onPress={() => setIsDropdownOpen(false)}
              style={{ minWidth: 140 }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const field = inputToken;
