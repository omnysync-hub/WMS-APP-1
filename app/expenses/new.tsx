import { useRef, useState } from "react";
import {
  Alert,
  Image,
  ScrollView,
  Text,
  View,
} from "react-native";
import { Card } from "@/components/ui/Card";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MeterReadingsApi } from "@/services/meterReadings";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import { Camera, Check, ChevronDown, ImagePlus, X } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { api } from "@/services/api";
import { isQueuedOfflineResult, newIdempotencyKey } from "@/services/jobsService";
import { pktServerTodayKey } from "@/lib/pktTime";
import { downscaleJpegDataUrl } from "@/lib/photoDownscale";
import { useAuthStore } from "@/store/authStore";
import {  colors, radius, space, tapMin, type, input as inputToken, layout, icon, motion } from "@/constants/theme";
import { toast } from "@/store/toastStore";
import { haptic } from "@/lib/haptics";

type Draft = {
  key: string;
  amount: string;
  note: string;
  category: ExpenseCategory;
  /** Optional receipt photos as inline data:image URLs (sent as photos/receiptUrls). */
  receiptPhotos: string[];
};

const CATEGORIES = ["Food", "Fuel", "Commission", "Parking & Tolls", "Transport", "Materials", "Lodging", "Communication", "Other"] as const;
type ExpenseCategory = (typeof CATEGORIES)[number];

/**
 * Display label for a category value. The stored/sent value stays "Fuel"
 * (the ERP category, GL 52101); technicians and the Expenses tab call it
 * petrol, so the picker shows "Petrol (Fuel)" — same wording pattern as
 * the tab's "Petrol (auto)" label for auto petrol claims.
 */
function categoryLabel(category: ExpenseCategory): string {
  return category === "Fuel" ? "Petrol (Fuel)" : category;
}

function blankDraft(): Draft {
  return { key: `e-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, amount: "", note: "", category: "Food", receiptPhotos: [] };
}

const MAX_RECEIPT_PHOTO_BYTES = 2_000_000;
/** Hardening A10/B14: caps mirroring the Finish screen — 4 photos per
 * row and an 8M-char encoded budget per row; the draft itself is capped
 * at 10 rows. The old form allowed 10 photos × up to 2 MB per row with
 * uncapped rows, all retained as data URLs in component state. */
const MAX_PHOTOS_PER_ROW = 4;
const MAX_ROW_PHOTO_CHARS = 8_000_000;
const MAX_DRAFT_ROWS = 10;

/** Same capture pattern as the job completion photos (app/jobs/complete-modal.tsx). */
async function uriToDataUrl(uri: string): Promise<string> {
  const info = await FileSystem.getInfoAsync(uri);
  if (info.exists && typeof info.size === "number" && info.size > MAX_RECEIPT_PHOTO_BYTES) {
    throw new Error("That photo is too large. Choose a smaller image or retake it.");
  }
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const lower = uri.toLowerCase();
  const mime = lower.includes(".png")
    ? "image/png"
    : lower.includes(".webp")
      ? "image/webp"
      : "image/jpeg";
  // Hardening B13 (scoped): store the downscaled copy — receipts stay
  // legible at 1600px while state/upload/queue payloads shrink several×.
  return downscaleJpegDataUrl(`data:${mime};base64,${base64}`);
}

function todayPkt() {
  // The expense's recorded date is the Pakistan calendar day by the
  // SERVER's clock (hardening C8) — a wrong device clock must not file
  // the expense under the wrong day.
  return pktServerTodayKey();
}

export default function NewExpenseScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const technicianId = useAuthStore((s) => s.employee?.id);
  const [rows, setRows] = useState<Draft[]>([blankDraft()]);
  const [openCategoryKey, setOpenCategoryKey] = useState<string | null>(null);

  // Item 1 (client batch 2026-12-08): the technician's HR-assigned bike
  // comes automatically in the expense section — shown on Fuel rows so a
  // petrol claim is visibly against their own bike, no typing. Same
  // query (and cache) as the Meter tab; display-only, the claim payload
  // is unchanged.
  const bikeQuery = useQuery({
    queryKey: ["meter-readings", todayPkt(), technicianId],
    enabled: !!technicianId,
    queryFn: () => MeterReadingsApi.listForDate(todayPkt()),
    retry: false,
  });
  const assignedBike = bikeQuery.data?.assignedBike ?? null;

  // Audit F1: each row POSTs independently. With Promise.all, one row's
  // failure rejected the batch while the other rows HAD saved — a retry
  // then re-posted the saved rows as duplicate claims. Defences:
  // (a) a per-row Idempotency-Key, stable while the row's content is
  // unchanged (fingerprint), reminted when the row is edited — the ERP
  // dedupes a retry on the key (C1/E1), and the key also rides the
  // offline queue row so a drain replay dedupes too;
  // (b) allSettled semantics: rows that saved (or queued) LEAVE the
  // screen, only failed rows stay for correction and retry.
  const rowKeysRef = useRef<Map<string, { fingerprint: string; key: string }>>(new Map());
  const keyForRow = (rowKey: string, fingerprint: string) => {
    const existing = rowKeysRef.current.get(rowKey);
    if (existing && existing.fingerprint === fingerprint) return existing.key;
    const key = newIdempotencyKey("exp");
    rowKeysRef.current.set(rowKey, { fingerprint, key });
    return key;
  };

  const mutation = useMutation({
    mutationFn: async () => {
      if (!technicianId) throw new Error("Not signed in");

      const entered = rows.filter((r) => r.amount.trim() || r.note.trim());
      if (entered.length === 0) throw new Error("Enter at least one expense");
      if (entered.some((r) => !/^\d+(\.\d{1,2})?$/.test(r.amount.trim()))) {
        throw new Error("Use a valid amount with up to 2 decimal places");
      }

      const valid = entered.map((r) => ({
        rowKey: r.key,
        amount: Number(r.amount.trim()),
        category: r.category,
        note: r.note.trim() || `${r.category} expense`,
        // Hardening B14: photos are sent ONCE, as receiptUrls. The old
        // payload sent the same array three times (receiptUrl +
        // receiptUrls + photos) — tripling a multi-MB upload on 2G and
        // tripling it again inside the offline queue's SQLite copy. The
        // ERP reads receiptUrls with the same precedence and stores the
        // identical receiptUrl/receiptUrls pair (verified in
        // src/app/api/mobile/expenses/route.ts).
        receiptUrls: r.receiptPhotos.length > 0 ? r.receiptPhotos : undefined,
      }));

      if (valid.some((r) => !Number.isFinite(r.amount) || r.amount <= 0)) {
        throw new Error("Every expense amount must be greater than zero");
      }
      if (valid.some((r) => r.amount > 1_000_000)) {
        throw new Error("An expense cannot exceed PKR 1,000,000");
      }
      if (entered.some((r) => r.category === "Other" && r.note.trim().length < 3)) {
        throw new Error("Describe each other expense in at least 3 characters");
      }
      if (valid.some((r) => r.note.length > 200)) {
        throw new Error("Expense notes cannot exceed 200 characters");
      }

      // Each row is an independent POST /api/mobile/expenses (the server
      // allocates it across that day's jobs in its own transaction) — there
      // is no ordering between rows, so submit them in parallel.
      // allSettled (not Promise.all): one row's failure must not strand
      // the rows that already saved into a blind full-batch retry.
      const expenseDate = todayPkt();
      const settled = await Promise.allSettled(
        valid.map((row) => {
          const { rowKey, ...payload } = row;
          const fingerprint = JSON.stringify(payload);
          return api.submitTechnicianExpense(
            {
              technicianId,
              amount: row.amount,
              category: row.category,
              note: row.note,
              expenseDate,
              receiptUrls: row.receiptUrls,
            },
            keyForRow(rowKey, fingerprint)
          );
        })
      );

      const savedKeys = new Set<string>();
      const results: unknown[] = [];
      let firstFailure: unknown = null;
      settled.forEach((outcome, i) => {
        if (outcome.status === "fulfilled") {
          savedKeys.add(valid[i].rowKey);
          results.push(outcome.value);
        } else if (firstFailure === null) {
          firstFailure = outcome.reason;
        }
      });

      if (savedKeys.size > 0) {
        // Saved/queued rows leave the screen (and their keys are retired)
        // so a retry can only ever re-send the rows that actually failed.
        for (const key of savedKeys) rowKeysRef.current.delete(key);
        setRows((prev) => {
          const remaining = prev.filter((r) => !savedKeys.has(r.key));
          return remaining.length > 0 ? remaining : [blankDraft()];
        });
        void queryClient.invalidateQueries({ queryKey: ["jobs", technicianId] });
        void queryClient.invalidateQueries({ queryKey: ["expenses", technicianId] });
      }

      if (firstFailure !== null) {
        const savedNote =
          savedKeys.size > 0
            ? `${savedKeys.size} expense${savedKeys.size === 1 ? "" : "s"} saved. `
            : "";
        throw new Error(
          `${savedNote}The rest couldn't be saved and ${savedKeys.size > 0 ? "are" : "is"} still on screen — fix and save again. (${
            firstFailure instanceof Error ? firstFailure.message : "request failed"
          })`
        );
      }
      return results as Array<{ queued?: boolean }>;
    },
    onSuccess: (results) => {
      void queryClient.invalidateQueries({ queryKey: ["jobs", technicianId] });
      void queryClient.invalidateQueries({ queryKey: ["expenses", technicianId] });
      // apiRequest resolves `{ queued: true }` when a submit never reached
      // the ERP (network failure) — reporting that as "saved" was the
      // Dec-01 false-success defect class, fixed on the job flows but
      // missed here. A queued expense the server later rejects (4xx) is
      // dropped by the sync drain, so the technician must know it is NOT
      // saved yet.
      if (results.some((r) => isQueuedOfflineResult(r))) {
        toast(
          "Offline — expense queued, NOT saved yet. It will send when you reconnect; check your expenses before re-entering it.",
          "error"
        );
        router.back();
        return;
      }
      toast(
        results.length === 1
          ? "Expense saved"
          : `${results.length} expenses saved`,
        "success"
      );
      router.back();
    },
    onError: (e: Error) => {
      // One message only (QA D5): the modal must be acknowledged;
      // a toast with the same text behind it was duplicate feedback.
      Alert.alert("Couldn't save", e.message);
    },
  });

  function updateRow(key: string, patch: Partial<Draft>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function addRow() {
    void haptic.press();
    // Hardening A10: cap the draft — each row can hold megabytes of data
    // URLs in state, and rows were previously unlimited.
    if (rows.length >= MAX_DRAFT_ROWS) {
      Alert.alert("Too many expenses", `Save these ${MAX_DRAFT_ROWS} first, then add more.`);
      return;
    }
    setRows((prev) => [...prev, blankDraft()]);
  }

  function removeRow(key: string) {
    void haptic.select();
    setRows((prev) => (prev.length <= 1 ? [blankDraft()] : prev.filter((r) => r.key !== key)));
  }

  async function attachReceiptPhotos(key: string, uris: string[]) {
    try {
      // Hardening A10: encode SEQUENTIALLY with a running per-row char
      // budget (the Finish screen's pattern) instead of Promise.all —
      // parallel encodes of several 2 MB photos spiked memory exactly
      // when a 2 GB phone could least afford it, and the row total was
      // unbounded.
      const row = rows.find((r) => r.key === key);
      let budget = MAX_ROW_PHOTO_CHARS - (row?.receiptPhotos.join("").length ?? 0);
      let slots = MAX_PHOTOS_PER_ROW - (row?.receiptPhotos.length ?? 0);
      const dataUrls: string[] = [];
      let dropped = 0;
      for (const uri of uris) {
        if (slots <= 0 || budget <= 0) {
          dropped++;
          continue;
        }
        const dataUrl = await uriToDataUrl(uri);
        if (dataUrl.length > budget) {
          dropped++;
          continue;
        }
        budget -= dataUrl.length;
        slots--;
        dataUrls.push(dataUrl);
      }
      if (dataUrls.length > 0) {
        setRows((prev) =>
          prev.map((r) => {
            if (r.key !== key) return r;
            const merged = [...r.receiptPhotos, ...dataUrls].slice(0, MAX_PHOTOS_PER_ROW);
            return { ...r, receiptPhotos: merged };
          })
        );
      }
      if (dropped > 0) {
        Alert.alert(
          "Some photos weren't added",
          `Each expense can hold up to ${MAX_PHOTOS_PER_ROW} receipt photos within a size limit. ${dropped} photo${dropped === 1 ? " was" : "s were"} left out.`
        );
      }
    } catch (e) {
      Alert.alert("Couldn't attach photo", e instanceof Error ? e.message : "Please try again.");
    }
  }

  function removeReceiptPhoto(key: string, photoIndex: number) {
    void haptic.select();
    setRows((prev) =>
      prev.map((r) => {
        if (r.key !== key) return r;
        return {
          ...r,
          receiptPhotos: r.receiptPhotos.filter((_, idx) => idx !== photoIndex),
        };
      })
    );
  }

  async function addReceiptFromCamera(key: string) {
    const row = rows.find((r) => r.key === key);
    if (row && row.receiptPhotos.length >= MAX_PHOTOS_PER_ROW) {
      Alert.alert("Photo limit", `You can attach up to ${MAX_PHOTOS_PER_ROW} photos per expense.`);
      return;
    }
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Camera blocked", "Allow camera access to photograph the receipt.");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.45,
      allowsEditing: false,
    });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    void haptic.press();
    await attachReceiptPhotos(key, [result.assets[0].uri]);
  }

  async function addReceiptFromLibrary(key: string) {
    const row = rows.find((r) => r.key === key);
    const remaining = MAX_PHOTOS_PER_ROW - (row?.receiptPhotos.length ?? 0);
    if (remaining <= 0) {
      Alert.alert("Photo limit", `You can attach up to ${MAX_PHOTOS_PER_ROW} photos per expense.`);
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Photos blocked", "Allow photo access to attach receipt pictures.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.45,
      allowsMultipleSelection: true,
      selectionLimit: remaining,
    });
    if (result.canceled || !result.assets?.length) return;
    void haptic.press();
    const uris = result.assets.map((a) => a.uri).filter(Boolean);
    await attachReceiptPhotos(key, uris);
  }

  const filledCount = rows.filter((r) => r.amount.trim() || r.note.trim()).length;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
      keyboardShouldPersistTaps="handled"
    >
      <ScreenHeader
        title="Log expenses"
        subtitle="Add one or many. Each cost is divided equally across the jobs you handled that day."
      />

      {rows.map((row, index) => (
        <Card
          key={row.key}
          entranceDelay={Math.min(index, 5) * motion.stagger}
          style={{ marginBottom: layout.stack }}
        >
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              gap: space.md,
              marginBottom: space.md,
            }}
          >
            <Text style={{ color: colors.text, ...type.heading }}>
              Expense {index + 1}
            </Text>
            {rows.length > 1 ? (
              <PressableScale
                onPress={() => removeRow(row.key)}
                style={{ minHeight: tapMin, minWidth: tapMin, justifyContent: "center", alignItems: "center", paddingHorizontal: space.sm }}
              >
                <Text style={{ color: colors.danger, fontWeight: "700" }}>Remove</Text>
              </PressableScale>
            ) : null}
          </View>

          <Text style={{ color: colors.textDim, marginBottom: space.xs, ...type.label }}>
            Category
          </Text>
          <PressableScale
            testID="expense-category"
            accessibilityRole="button"
            accessibilityLabel={`Expense category, ${categoryLabel(row.category)}`}
            onPress={() => setOpenCategoryKey((current) => current === row.key ? null : row.key)}
            style={[field, { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: openCategoryKey === row.key ? 0 : space.md }]}
          >
            <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, flex: 1 }}>{categoryLabel(row.category)}</Text>
            <ChevronDown size={icon.control} strokeWidth={icon.stroke} color={colors.textMuted} />
          </PressableScale>
          {openCategoryKey === row.key ? (
            <View style={{ borderWidth: 1, borderTopWidth: 0, borderColor: colors.border, borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md, overflow: "hidden", marginBottom: space.md }}>
              {CATEGORIES.map((category) => (
                <PressableScale
                  key={category}
                  onPress={() => {
                    updateRow(row.key, { category });
                    setOpenCategoryKey(null);
                  }}
                  style={{ minHeight: tapMin, paddingHorizontal: space.md, backgroundColor: row.category === category ? colors.primaryMuted : colors.surfaceElevated, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: category === CATEGORIES[0] ? 0 : 1, borderTopColor: colors.divider }}
                >
                  <Text style={{ color: colors.text, fontWeight: row.category === category ? "800" : "600" }}>{categoryLabel(category)}</Text>
                  {row.category === category ? <Check size={icon.control} strokeWidth={2.6} color={colors.focus} /> : null}
                </PressableScale>
              ))}
            </View>
          ) : null}

          {row.category === "Fuel" && assignedBike ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: space.sm,
                marginBottom: space.md,
                paddingHorizontal: space.sm,
                paddingVertical: space.sm,
                borderRadius: radius.md,
                backgroundColor: colors.primarySoft,
                borderWidth: 1,
                borderColor: colors.primary,
              }}
            >
              <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>
                Your bike: {assignedBike.registration ?? assignedBike.name}
                {assignedBike.registration && assignedBike.name && assignedBike.name.toUpperCase() !== assignedBike.registration.toUpperCase()
                  ? ` · ${assignedBike.name}`
                  : ""}
              </Text>
            </View>
          ) : null}

          <Text style={{ color: colors.textDim, marginBottom: space.xs, ...type.label }}>
            Amount (PKR)
          </Text>
          <TextField
            testID="expense-amount"
            value={row.amount}
            onChangeText={(t) => updateRow(row.key, { amount: t })}
            keyboardType="decimal-pad"
            placeholder="e.g. 1200"
            placeholderTextColor={colors.placeholder}
            style={field}
          />

          <Text
            style={{
              color: colors.textDim,
              marginTop: space.md,
              marginBottom: space.xs,
              ...type.label,
            }}
          >
            What for?
          </Text>
          <TextField
            testID="expense-note"
            value={row.note}
            onChangeText={(t) => updateRow(row.key, { note: t })}
            maxLength={180}
            placeholder={row.category === "Food" ? "e.g. Lunch during site visit" : row.category === "Fuel" ? "e.g. Fuel for job travel" : "What was this expense for?"}
            placeholderTextColor={colors.placeholder}
            style={field}
          />

          <View
            style={{
              marginTop: space.md,
              marginBottom: space.xs,
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <Text style={{ color: colors.textDim, ...type.label }}>
              Receipt photos {row.receiptPhotos.length > 0 ? `(${row.receiptPhotos.length}/${MAX_PHOTOS_PER_ROW})` : "(optional)"}
            </Text>
          </View>

          {row.receiptPhotos.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: space.sm, paddingVertical: space.xs, marginBottom: space.sm }}
            >
              {row.receiptPhotos.map((photoUri, pIdx) => (
                <View
                  key={pIdx}
                  style={{
                    position: "relative",
                    width: 96,
                    height: 96,
                    borderRadius: radius.md,
                    overflow: "hidden",
                    borderWidth: 1,
                    borderColor: colors.border,
                  }}
                >
                  <Image
                    source={{ uri: photoUri }}
                    style={{ width: "100%", height: "100%", backgroundColor: colors.surfaceElevated }}
                    resizeMode="cover"
                  />
                  <PressableScale
                    onPress={() => removeReceiptPhoto(row.key, pIdx)}
                    style={{
                      position: "absolute",
                      top: 0,
                      right: 0,
                      backgroundColor: "rgba(0,0,0,0.7)",
                      borderRadius: 24,
                      width: tapMin,
                      height: tapMin,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                    accessibilityLabel="Remove receipt photo"
                  >
                    <X size={icon.inline} strokeWidth={2.6} color="#ffffff" />
                  </PressableScale>
                </View>
              ))}
            </ScrollView>
          ) : null}

          {row.receiptPhotos.length < MAX_PHOTOS_PER_ROW ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              <PressableScale
                onPress={() => void addReceiptFromCamera(row.key)}
                style={[receiptButton, { flexGrow: 1, flexBasis: 120 }]}
              >
                <Camera size={icon.control} strokeWidth={icon.stroke} color={colors.focus} />
                <Text style={{ color: colors.text, fontWeight: "700" }}>
                  {row.receiptPhotos.length === 0 ? "Camera" : "+ Camera"}
                </Text>
              </PressableScale>
              <PressableScale
                onPress={() => void addReceiptFromLibrary(row.key)}
                style={[receiptButton, { flexGrow: 1, flexBasis: 120 }]}
              >
                <ImagePlus size={icon.control} strokeWidth={icon.stroke} color={colors.focus} />
                <Text style={{ color: colors.text, fontWeight: "700" }}>
                  {row.receiptPhotos.length === 0 ? "Gallery" : "+ Gallery"}
                </Text>
              </PressableScale>
            </View>
          ) : null}
        </Card>
      ))}

      <Button title="Add another expense" variant="secondary" onPress={addRow} />

      <Button
        testID="expense-save"
        title={
          filledCount <= 1
            ? "Save expense"
            : `Save ${filledCount} expenses`
        }
        loading={mutation.isPending}
        style={{ marginTop: space.md }}
        onPress={() => mutation.mutate()}
      />
    </ScrollView>
  );
}

const field = inputToken;

const receiptButton = {
  minHeight: tapMin,
  flexDirection: "row" as const,
  alignItems: "center" as const,
  justifyContent: "center" as const,
  gap: 8,
  backgroundColor: colors.surfaceElevated,
  borderColor: colors.border,
  borderWidth: 1,
  borderRadius: radius.md,
  paddingHorizontal: space.md,
};
