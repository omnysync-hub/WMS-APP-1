import { useState } from "react";
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Camera, Check, ChevronDown, Image as ImageIcon, X as XIcon } from "lucide-react-native";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system";
import { Button } from "@/components/ui/Button";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { api } from "@/services/api";
import { useAuthStore } from "@/store/authStore";
import { colors, radius, space, tapMin, type } from "@/constants/theme";
import { toast } from "@/store/toastStore";
import { haptic } from "@/lib/haptics";

type Draft = {
  key: string;
  amount: string;
  note: string;
  category: ExpenseCategory;
  photoUris: string[];
};

const CATEGORIES = ["Food", "Fuel", "Parking & Tolls", "Transport", "Materials", "Lodging", "Communication", "Other"] as const;
type ExpenseCategory = (typeof CATEGORIES)[number];

const MAX_PHOTOS_PER_EXPENSE = 5;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

async function uriToDataUrl(uri: string): Promise<string> {
  const info = await FileSystem.getInfoAsync(uri);
  if (info.exists && typeof info.size === "number" && info.size > MAX_PHOTO_BYTES) {
    throw new Error("A photo is too large (over 5MB). Please retake or choose a smaller image.");
  }
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return `data:image/jpeg;base64,${base64}`;
}

function blankDraft(): Draft {
  return {
    key: `e-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    amount: "",
    note: "",
    category: "Food",
    photoUris: [],
  };
}

function todayOnDevice() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function NewExpenseScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const technicianId = useAuthStore((s) => s.employee?.id);
  const [rows, setRows] = useState<Draft[]>([blankDraft()]);
  const [openCategoryKey, setOpenCategoryKey] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!technicianId) throw new Error("Not signed in");

      const entered = rows.filter((r) => r.amount.trim() || r.note.trim());
      if (entered.length === 0) throw new Error("Enter at least one expense");
      if (entered.some((r) => !/^\d+(\.\d{1,2})?$/.test(r.amount.trim()))) {
        throw new Error("Use a valid amount with up to 2 decimal places");
      }

      const valid = entered.map((r) => ({
        amount: Number(r.amount.trim()),
        category: r.category,
        note: r.note.trim() || `${r.category} expense`,
        photoUris: r.photoUris,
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

      const results = [];
      for (const row of valid) {
        const encodedPhotos: string[] = [];
        for (const uri of row.photoUris) {
          const dataUrl = await uriToDataUrl(uri);
          encodedPhotos.push(dataUrl);
        }
        const res = await api.submitTechnicianExpense({
          technicianId,
          amount: row.amount,
          category: row.category,
          note: row.note,
          expenseDate: todayOnDevice(),
          photos: encodedPhotos,
          receiptUrl: encodedPhotos[0],
        });
        results.push(res);
      }
      return results;
    },
    onSuccess: (results) => {
      void queryClient.invalidateQueries({ queryKey: ["jobs", technicianId] });
      toast(
        results.length === 1
          ? "Expense saved"
          : `${results.length} expenses saved`,
        "success"
      );
      router.back();
    },
    onError: (e: Error) => {
      toast(e.message, "error");
      Alert.alert("Couldn't save", e.message);
    },
  });

  function updateRow(key: string, patch: Partial<Draft>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function addRow() {
    void haptic.press();
    setRows((prev) => [...prev, blankDraft()]);
  }

  function removeRow(key: string) {
    void haptic.select();
    setRows((prev) => (prev.length <= 1 ? [blankDraft()] : prev.filter((r) => r.key !== key)));
  }

  async function pickPhotos(key: string, source: "camera" | "library") {
    const row = rows.find((r) => r.key === key);
    if (!row) return;
    if (row.photoUris.length >= MAX_PHOTOS_PER_EXPENSE) {
      Alert.alert("Limit reached", `You can attach up to ${MAX_PHOTOS_PER_EXPENSE} photos per expense.`);
      return;
    }

    if (source === "camera") {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Camera permission", "Camera access is needed to photograph expense receipts.");
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.45,
        allowsEditing: false,
      });
      if (!res.canceled && res.assets?.[0]?.uri) {
        void haptic.press();
        updateRow(key, { photoUris: [...row.photoUris, res.assets[0].uri].slice(0, MAX_PHOTOS_PER_EXPENSE) });
      }
    } else {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Photo permission", "Gallery access is needed to select receipt photos.");
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.45,
        allowsMultipleSelection: true,
        selectionLimit: MAX_PHOTOS_PER_EXPENSE - row.photoUris.length,
      });
      if (!res.canceled && res.assets?.length) {
        void haptic.press();
        updateRow(key, {
          photoUris: [...row.photoUris, ...res.assets.map((a) => a.uri)].slice(0, MAX_PHOTOS_PER_EXPENSE),
        });
      }
    }
  }

  function removePhoto(key: string, photoIndex: number) {
    void haptic.select();
    const row = rows.find((r) => r.key === key);
    if (!row) return;
    updateRow(key, {
      photoUris: row.photoUris.filter((_, i) => i !== photoIndex),
    });
  }

  const filledCount = rows.filter((r) => r.amount.trim() || r.note.trim()).length;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space.lg, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
    >
      <ScreenHeader
        title="Log expenses"
        subtitle="Add one or many. Each cost is divided equally across the jobs you handled that day."
      />

      {rows.map((row, index) => (
        <View
          key={row.key}
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: radius.lg,
            padding: space.lg,
            marginBottom: space.md,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: space.md,
            }}
          >
            <Text style={{ color: colors.text, fontWeight: "800" }}>
              Expense {index + 1}
            </Text>
            {rows.length > 1 ? (
              <Pressable
                onPress={() => removeRow(row.key)}
                style={{ minHeight: tapMin, justifyContent: "center", paddingHorizontal: 4 }}
              >
                <Text style={{ color: colors.danger, fontWeight: "700" }}>Remove</Text>
              </Pressable>
            ) : null}
          </View>

          <Text style={{ color: colors.textDim, marginBottom: space.xs, ...type.label }}>
            Category
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Expense category, ${row.category}`}
            onPress={() => setOpenCategoryKey((current) => current === row.key ? null : row.key)}
            style={[field, { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: openCategoryKey === row.key ? 0 : space.md }]}
          >
            <Text style={{ color: colors.text, fontSize: 16 }}>{row.category}</Text>
            <ChevronDown size={19} color={colors.textMuted} />
          </Pressable>
          {openCategoryKey === row.key ? (
            <View style={{ borderWidth: 1, borderTopWidth: 0, borderColor: colors.border, borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md, overflow: "hidden", marginBottom: space.md }}>
              {CATEGORIES.map((category) => (
                <Pressable
                  key={category}
                  onPress={() => {
                    updateRow(row.key, { category });
                    setOpenCategoryKey(null);
                  }}
                  style={{ minHeight: tapMin, paddingHorizontal: space.md, backgroundColor: row.category === category ? colors.primaryMuted : colors.surfaceElevated, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: category === CATEGORIES[0] ? 0 : 1, borderTopColor: colors.border }}
                >
                  <Text style={{ color: colors.text, fontWeight: row.category === category ? "800" : "600" }}>{category}</Text>
                  {row.category === category ? <Check size={18} color={colors.primary} /> : null}
                </Pressable>
              ))}
            </View>
          ) : null}

          <Text style={{ color: colors.textDim, marginBottom: space.xs, ...type.label }}>
            Amount (PKR)
          </Text>
          <TextInput
            value={row.amount}
            onChangeText={(t) => updateRow(row.key, { amount: t })}
            keyboardType="decimal-pad"
            placeholder="1200"
            placeholderTextColor={colors.textDim}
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
          <TextInput
            value={row.note}
            onChangeText={(t) => updateRow(row.key, { note: t })}
            maxLength={180}
            placeholder={row.category === "Food" ? "Lunch during site visit" : row.category === "Fuel" ? "Fuel for job travel" : "What was this expense for?"}
            placeholderTextColor={colors.textDim}
            style={field}
          />

          {/* Proof & Receipt Photos */}
          <View style={{ marginTop: space.md }}>
            <Text style={{ color: colors.textDim, marginBottom: space.xs, ...type.label }}>
              Receipt & Proof Photos {row.photoUris.length > 0 ? `(${row.photoUris.length}/${MAX_PHOTOS_PER_EXPENSE})` : "(Optional)"}
            </Text>

            {row.photoUris.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: space.sm }}>
                <View style={{ flexDirection: "row", gap: space.sm }}>
                  {row.photoUris.map((uri, photoIdx) => (
                    <View key={photoIdx} style={{ position: "relative" }}>
                      <Image
                        source={{ uri }}
                        style={{
                          width: 68,
                          height: 68,
                          borderRadius: radius.md,
                          borderWidth: 1,
                          borderColor: colors.border,
                        }}
                      />
                      <Pressable
                        onPress={() => removePhoto(row.key, photoIdx)}
                        style={{
                          position: "absolute",
                          top: -6,
                          right: -6,
                          backgroundColor: colors.danger,
                          width: 22,
                          height: 22,
                          borderRadius: 11,
                          alignItems: "center",
                          justifyContent: "center",
                          borderWidth: 1.5,
                          borderColor: colors.surface,
                        }}
                      >
                        <XIcon size={12} color="#fff" />
                      </Pressable>
                    </View>
                  ))}
                </View>
              </ScrollView>
            ) : null}

            {row.photoUris.length < MAX_PHOTOS_PER_EXPENSE && (
              <View style={{ flexDirection: "row", gap: space.sm }}>
                <Pressable
                  onPress={() => void pickPhotos(row.key, "camera")}
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    paddingVertical: 10,
                    paddingHorizontal: space.sm,
                    backgroundColor: colors.surfaceElevated,
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: colors.border,
                  }}
                >
                  <Camera size={16} color={colors.primary} />
                  <Text style={{ color: colors.text, fontSize: 13, fontWeight: "600" }}>Take Photo</Text>
                </Pressable>

                <Pressable
                  onPress={() => void pickPhotos(row.key, "library")}
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    paddingVertical: 10,
                    paddingHorizontal: space.sm,
                    backgroundColor: colors.surfaceElevated,
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: colors.border,
                  }}
                >
                  <ImageIcon size={16} color={colors.primary} />
                  <Text style={{ color: colors.text, fontSize: 13, fontWeight: "600" }}>Gallery</Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
      ))}

      <Button title="Add another expense" variant="secondary" onPress={addRow} />

      <Button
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

const field = {
  backgroundColor: colors.surfaceElevated,
  borderColor: colors.border,
  borderWidth: 1,
  borderRadius: radius.md,
  color: colors.text,
  padding: space.md,
  minHeight: 48,
  fontSize: 16,
} as const;
