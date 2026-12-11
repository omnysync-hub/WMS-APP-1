import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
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
import { colors, radius, space, tapMin, type } from "@/constants/theme";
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
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${p.name}${p.sku ? `, SKU ${p.sku}` : ""}`}
      onPress={() => onToggle(p.id)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 14,
        paddingHorizontal: 14,
        borderRadius: radius.md,
        backgroundColor: on ? colors.primaryMuted : colors.surface,
        borderWidth: 1,
        borderColor: on ? colors.primary : colors.border,
        marginBottom: 8,
        minHeight: 56,
      }}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 6,
          borderWidth: 2,
          borderColor: on ? colors.text : colors.border,
          backgroundColor: on ? colors.primary : "transparent",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {on ? <Check size={14} color="#fff" strokeWidth={3} /> : null}
      </View>

      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>
          {p.name}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 3 }}>
          {p.sku ? (
            <Text style={{ color: colors.textDim, fontSize: 13 }}>
              SKU: {p.sku}
            </Text>
          ) : null}
          {p.unitPrice != null ? (
            <Text style={{ color: colors.primary, fontSize: 13, fontWeight: "700" }}>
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
    </Pressable>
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
      toast(e.message, "error");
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
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  if (!jobStarted) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, padding: space.lg }}>
        <ScreenHeader
          title="Request inventory"
          subtitle={`Job ${jobNumber || jobId} — request stock from warehouse`}
        />
        <View style={{ gap: 10, marginTop: space.md }}>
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
        contentContainerStyle={{ padding: space.lg, paddingBottom: 40 }}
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

        <Pressable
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
            minHeight: tapMin,
            marginBottom: space.lg,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
            <Package size={20} color={colors.primary} />
            <Text
              style={{
                color: selectedProducts.length > 0 ? colors.text : colors.textDim,
                fontSize: 15,
                fontWeight: selectedProducts.length > 0 ? "700" : "500",
                flex: 1,
              }}
              numberOfLines={1}
            >
              {selectedProducts.length > 0
                ? `${selectedProducts.length} part${selectedProducts.length === 1 ? "" : "s"} selected from store`
                : products.length > 0
                  ? `Choose parts from warehouse (${products.length} available)...`
                  : "Loading warehouse parts..."}
            </Text>
          </View>
          <ChevronDown size={20} color={colors.textDim} />
        </Pressable>

        {/* Selected Catalog Parts */}
        {selectedProducts.length > 0 && (
          <View style={{ marginBottom: space.lg, gap: space.sm }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ color: colors.textDim, ...type.label }}>
                PARTS TO REQUEST ({selectedProducts.length})
              </Text>
              <Pressable
                onPress={() => setIsDropdownOpen(true)}
                style={{ paddingVertical: 4, paddingHorizontal: 8 }}
              >
                <Text style={{ color: colors.primary, fontWeight: "700", fontSize: 14 }}>
                  + Add more parts
                </Text>
              </Pressable>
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
                    padding: space.md,
                    gap: 10,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>
                        {p.name}
                      </Text>
                      {p.sku ? (
                        <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>
                          SKU: {p.sku}
                        </Text>
                      ) : null}
                      {p.unitPrice != null ? (
                        <Text style={{ color: colors.primary, fontSize: 13, fontWeight: "700", marginTop: 2 }}>
                          {formatMoney(p.unitPrice)}{p.unit ? ` / ${p.unit}` : ""}
                        </Text>
                      ) : null}
                      {p.stockQuantity != null ? (
                        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2 }}>
                          Warehouse Stock: {p.stockQuantity} {p.unit || "units"}
                        </Text>
                      ) : null}
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${p.name}`}
                      onPress={() => removeProduct(p.id)}
                      style={{ padding: 6 }}
                    >
                      <Trash2 size={18} color={colors.danger} />
                    </Pressable>
                  </View>

                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      backgroundColor: colors.surfaceElevated,
                      borderRadius: radius.sm,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                    }}
                  >
                    <Text style={{ color: colors.textDim, fontSize: 13, fontWeight: "600" }}>
                      Requested Quantity {p.unit ? `(${p.unit})` : ""}
                    </Text>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Decrease quantity"
                        onPress={() => updateQty(p.id, -1)}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: radius.sm,
                          backgroundColor: colors.surface,
                          borderWidth: 1,
                          borderColor: colors.border,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Minus size={14} color={colors.text} />
                      </Pressable>

                      <TextInput
                        value={qtyVal}
                        placeholder="Qty"
                        placeholderTextColor={colors.textDim}
                        onChangeText={(t) => setQtyDirect(p.id, t)}
                        onBlur={() => {
                          // Do not silently rewrite an empty/zero quantity to
                          // 1 — the Send validation blocks it with a message
                          // naming the part instead.
                        }}
                        keyboardType="decimal-pad"
                        style={{
                          minWidth: 54,
                          height: 32,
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

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Increase quantity"
                        onPress={() => updateQty(p.id, 1)}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: radius.sm,
                          backgroundColor: colors.surface,
                          borderWidth: 1,
                          borderColor: colors.border,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Plus size={14} color={colors.text} />
                      </Pressable>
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
              paddingHorizontal: space.lg,
              paddingTop: Math.max(insets.top, space.lg),
              paddingBottom: space.md,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <View>
              <Text style={{ color: colors.text, fontSize: 18, fontWeight: "800" }}>
                Select warehouse parts
              </Text>
              <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>
                Search and tap parts to include in your request
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close parts selector"
              onPress={() => setIsDropdownOpen(false)}
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: colors.surfaceElevated,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <X size={20} color={colors.text} />
            </Pressable>
          </View>

          {/* Search Box */}
          <View style={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                backgroundColor: colors.surface,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: colors.border,
                paddingHorizontal: 12,
              }}
            >
              <Search size={18} color={colors.textDim} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search by part name or SKU…"
                placeholderTextColor={colors.textDim}
                autoCorrect={false}
                autoCapitalize="none"
                style={{
                  flex: 1,
                  color: colors.text,
                  paddingHorizontal: 10,
                  paddingVertical: 12,
                  fontSize: 15,
                  minHeight: 46,
                }}
              />
              {search ? (
                <Pressable onPress={() => setSearch("")} style={{ padding: 4 }}>
                  <X size={16} color={colors.textDim} />
                </Pressable>
              ) : null}
            </View>
          </View>

          {/* Catalog List */}
          {productsQuery.isLoading ? (
            <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={{ color: colors.textDim, marginTop: 10 }}>Loading warehouse catalog…</Text>
            </View>
          ) : filteredProducts.length === 0 ? (
            <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: space.xl }}>
              <Text style={{ color: colors.textMuted, fontSize: 15, textAlign: "center" }}>
                No parts match “{search.trim()}”.
              </Text>
              <Text style={{ color: colors.textDim, fontSize: 14, marginTop: 6, textAlign: "center" }}>
                Try searching with a different keyword or SKU.
              </Text>
            </View>
          ) : (
            <FlatList
              data={filteredProducts}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 110 + insets.bottom }}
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
              paddingHorizontal: space.md,
              paddingTop: space.md,
              paddingBottom: Math.max(insets.bottom, space.md),
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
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

const field = {
  backgroundColor: colors.surface,
  borderWidth: 1,
  borderColor: colors.border,
  borderRadius: radius.md,
  color: colors.text,
  paddingHorizontal: space.md,
  paddingVertical: 14,
  fontSize: 16,
  minHeight: 48,
} as const;
