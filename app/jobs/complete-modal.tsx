import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Image,
  ScrollView,
  Text,
  Modal,
  View,
} from "react-native";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { Chip } from "@/components/ui/Chip";
import { LoadingCards } from "@/components/ui/Skeleton";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import { Banknote, Camera, Check, CheckCircle2, ImagePlus, Minus, Plus, Search, Wrench, X } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { addJobServices, fetchJob, fetchWarehouseProducts, isServiceProduct, isQueuedOfflineResult, newIdempotencyKey, requestRateChange, returnJobStock, transitionJob, uploadJobPhoto } from "@/services/jobsService";
import { isNetworkFailure } from "@/services/api";
import {
  clearFinishState,
  getFinishState,
  saveFinishDraft,
  saveFinishSession,
  type FinishDraft,
} from "@/services/finishState";
import { useAuthStore } from "@/store/authStore";
import {  colors, radius, space, tapMin, type, input as inputToken, layout, icon, motion } from "@/constants/theme";
import { toast } from "@/store/toastStore";
import { haptic } from "@/lib/haptics";
import { formatMoney, parseJobLine, calculateJobBilling, isTechnicianDoneStatus } from "@/lib/jobLineFormat";
import { noCollectionCopy, technicianCollects } from "@/lib/jobCollection";
import type { JobItem } from "@/types";

const PAYMENTS = [
  { id: "cash", label: "Cash" },
  { id: "online", label: "Online" },
  { id: "cheque", label: "Cheque" },
  { id: "unmarked", label: "No payment" },
] as const;

const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 2_000_000;

/**
 * Audit P8: photos are uploaded as FILES at submit time (see
 * uploadJobPhoto) — nothing is base64-encoded anymore. This size check
 * stays as the fail-fast, no-side-effects validation so an oversized
 * photo is rejected before any stock is returned.
 */
async function assertPhotoSizes(uris: string[]): Promise<void> {
  for (const uri of uris) {
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists) {
      throw new Error("A proof photo is missing from the device. Please retake it.");
    }
    if (typeof info.size === "number" && info.size > MAX_PHOTO_BYTES) {
      throw new Error("A photo is too large. Choose a smaller image or retake it.");
    }
  }
}

/**
 * Hardening C16: copy a picked photo into the app's own storage
 * (documentDirectory/finish-drafts/<jobId>/) at pick time. Picker-cache
 * URIs can be purged by Android at any moment — most likely exactly when
 * the OS is killing background apps under memory pressure — which used
 * to lose the Finish photos (and, with them, the whole submit). Falls
 * back to the original URI if the copy fails.
 */
function finishDraftDir(jobId: string) {
  return `${FileSystem.documentDirectory}finish-drafts/${jobId}/`;
}

async function persistFinishPhoto(jobId: string, uri: string): Promise<string> {
  try {
    if (uri.startsWith(finishDraftDir(jobId))) return uri;
    const dir = finishDraftDir(jobId);
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const ext = uri.toLowerCase().includes(".png") ? "png" : "jpg";
    const dest = `${dir}${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    await FileSystem.copyAsync({ from: uri, to: dest });
    return dest;
  } catch {
    return uri;
  }
}

async function deleteFinishDraftFiles(jobId: string) {
  await FileSystem.deleteAsync(finishDraftDir(jobId), { idempotent: true }).catch(() => {});
}

export default function CompleteModal() {
  const { jobId, itemsJson } = useLocalSearchParams<{
    jobId: string;
    itemsJson?: string;
  }>();
  const router = useRouter();
  const qc = useQueryClient();
  const employee = useAuthStore((s) => s.employee);
  const actor = employee?.name ?? "Technician";

  const jobQuery = useQuery({
    queryKey: ["job", jobId],
    enabled: Boolean(jobId),
    queryFn: () => fetchJob(jobId!),
  });
  const [items, setItems] = useState<JobItem[]>([]);
  const [remarks, setRemarks] = useState("");
  const [paymentMeans, setPaymentMeans] =
    useState<(typeof PAYMENTS)[number]["id"]>("cash");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [unusedReason, setUnusedReason] = useState("");
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  const itemsInitializedRef = useRef(false);
  // Audit F1: one submit key per Finish-screen session. Every side-effecting
  // step of the submit derives its Idempotency-Key from it, so a retry of
  // the SAME submit replays/dedupes server-side (C1/E1) instead of
  // applying twice; the returned-lines set below gives the same protection
  // app-side even where the server doesn't honour the key yet.
  const submitKeyRef = useRef<string | null>(null);
  const returnedLinesRef = useRef<Set<string>>(new Set());
  // Audit P8: photo URI -> uploaded URL, per modal session, so a retried
  // submit never re-uploads a photo that already reached the server.
  const uploadedPhotosRef = useRef<Map<string, string>>(new Map());
  const getSubmitKey = () => (submitKeyRef.current ??= newIdempotencyKey("finish"));
  // Audit P6: ONE shared catalogue query — the same ["warehouse-products"]
  // key as add-services and inventory-request, so moving between those
  // screens reuses the cached download instead of fetching the full
  // ~238-product catalogue again under a different key. This screen's
  // slice (services only) is derived with `select`, and the query is
  // gated on the picker actually opening — it used to download the whole
  // catalogue on every Finish-screen mount even if never opened.
  const [showServicePicker, setShowServicePicker] = useState(false);
  const catalogQuery = useQuery({
    queryKey: ["warehouse-products"],
    queryFn: fetchWarehouseProducts,
    enabled: showServicePicker,
    select: (products) => products.filter(isServiceProduct),
  });
  // Rate-change proposal (one line's form open at a time). Rates stay
  // read-only here — this proposes a new rate for office approval.
  const [rateChangeOpenId, setRateChangeOpenId] = useState<string | null>(null);
  const [rateChangeRate, setRateChangeRate] = useState("");
  const [rateChangeNote, setRateChangeNote] = useState("");
  const [rateChangeError, setRateChangeError] = useState("");
  const [rateChangeSubmitting, setRateChangeSubmitting] = useState(false);

  const openRateChangeForm = (itemId: string, currentRate: number) => {
    void haptic.select();
    setRateChangeOpenId(itemId);
    setRateChangeRate(String(currentRate));
    setRateChangeNote("");
    setRateChangeError("");
  };

  const submitRateChange = async (itemId: string, currentRate: number) => {
    const proposedRate = Number(rateChangeRate);
    if (!Number.isFinite(proposedRate) || proposedRate < 0) {
      setRateChangeError("Enter a valid proposed rate (0 or more).");
      return;
    }
    if (proposedRate === currentRate) {
      setRateChangeError("Proposed rate must be different from the current rate.");
      return;
    }
    if (!rateChangeNote.trim()) {
      setRateChangeError("Add a note explaining why the rate should change.");
      return;
    }
    setRateChangeError("");
    setRateChangeSubmitting(true);
    try {
      const result = await requestRateChange(jobId!, itemId, proposedRate, rateChangeNote.trim());
      if (isQueuedOfflineResult(result)) {
        toast("Offline — rate change queued, not sent yet. It will send when you reconnect.", "error");
        return;
      }
      toast("Rate change requested — waiting for office approval", "success");
      setRateChangeOpenId(null);
      setRateChangeNote("");
      qc.invalidateQueries({ queryKey: ["job", jobId] });
    } catch (e) {
      setRateChangeError(e instanceof Error ? e.message : "Couldn't send the rate change request.");
    } finally {
      setRateChangeSubmitting(false);
    }
  };

  const [serviceSearch, setServiceSearch] = useState("");
  const [selectedServices, setSelectedServices] = useState<
    Array<{ id: string; name: string; unitPrice: number; qty: number }>
  >([]);

  const openServicePicker = () => {
    setSelectedServices([]);
    setServiceSearch("");
    setShowServicePicker(true);
  };

  const toggleSelectCatalogService = (svc: { id: string; name: string; unitPrice?: number }) => {
    void haptic.select();
    setSelectedServices((prev) => {
      const exists = prev.find((s) => s.id === svc.id);
      if (exists) {
        return prev.filter((s) => s.id !== svc.id);
      }
      return [
        ...prev,
        {
          id: svc.id,
          name: svc.name,
          unitPrice: Number(svc.unitPrice) || 0,
          qty: 1,
        },
      ];
    });
  };

  const updateSelectedServiceQty = (svcId: string, delta: number) => {
    void haptic.select();
    setSelectedServices((prev) =>
      prev.map((s) => {
        if (s.id !== svcId) return s;
        return { ...s, qty: Math.max(1, s.qty + delta) };
      })
    );
  };

  const handleConfirmSelectedServices = () => {
    if (selectedServices.length === 0) {
      setShowServicePicker(false);
      return;
    }
    const newItems: JobItem[] = selectedServices.map((svc) => ({
      id: `srv_local_${svc.id}_${Date.now()}`,
      name: svc.name,
      description: `[Service] ${svc.name}`,
      quantityPlanned: svc.qty,
      quantityActual: svc.qty,
      unitRate: svc.unitPrice,
      unitPrice: svc.unitPrice,
      isService: true,
    }));
    setItems((prev) => [...prev, ...newItems]);
    setShowServicePicker(false);
    toast(`${selectedServices.length} service(s) added`, "success");
  };

  useEffect(() => {
    if (itemsInitializedRef.current) return;
    // Prefill from the usage already saved on the job. The detail screen
    // passes its current items as itemsJson; the freshly fetched job is the
    // fallback (and the only source when itemsJson is empty/stale). Saved
    // usage lives in quantityActual — normalize it explicitly so what the
    // technician sees here is exactly what Submit sends: materials default
    // to 0 = "none used" (leftover flow below), services to planned qty.
    const normalize = (rows: JobItem[]): JobItem[] =>
      rows.map((it) => {
        const line = parseJobLine(it);
        return {
          ...it,
          quantityActual: line.isService
            ? Number(it.quantityActual ?? it.quantityPlanned ?? 1)
            : Number(it.quantityActual ?? 0),
        };
      });
    if (itemsJson) {
      try {
        const parsed = JSON.parse(itemsJson) as JobItem[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setItems(normalize(parsed));
          itemsInitializedRef.current = true;
          return;
        }
      } catch {
        /* fallback to query */
      }
    }
    if (jobQuery.data?.items) {
      setItems(normalize(jobQuery.data.items));
      itemsInitializedRef.current = true;
    }
  }, [itemsJson, jobQuery.data?.items]);

  // Hardening C5/C16: durable Finish state. On mount, reload any
  // persisted submit session (idempotency key + already-returned lines)
  // and form draft for this job — if Android killed the app mid-Finish,
  // the relaunched screen resumes exactly where it left off instead of
  // minting a new key and double-returning stock.
  const storedFinishRef = useRef<Awaited<ReturnType<typeof getFinishState>>>(null);
  const draftAppliedRef = useRef(false);
  const [finishStateReady, setFinishStateReady] = useState(false);

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    void getFinishState(jobId).then((stored) => {
      if (cancelled) return;
      storedFinishRef.current = stored;
      if (stored?.submitKey) submitKeyRef.current = stored.submitKey;
      if (stored?.returnedLineIds.length) {
        returnedLinesRef.current = new Set(stored.returnedLineIds);
      }
      setFinishStateReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  // If the job was completed elsewhere, the persisted session is stale —
  // drop it so it can never shadow a future action on this job.
  useEffect(() => {
    if (jobId && jobQuery.data?.status && isTechnicianDoneStatus(String(jobQuery.data.status))) {
      storedFinishRef.current = null;
      void clearFinishState(jobId);
    }
  }, [jobId, jobQuery.data?.status]);

  // Apply the restored draft once the items list exists.
  useEffect(() => {
    if (draftAppliedRef.current) return;
    const draft = storedFinishRef.current?.draft;
    if (!draft || items.length === 0) return;
    draftAppliedRef.current = true;
    setItems((prev) =>
      prev.map((it) => {
        const q = draft.quantities[it.id];
        return q === undefined ? it : { ...it, quantityActual: q };
      })
    );
    if (draft.remarks) setRemarks(draft.remarks);
    if (draft.paymentAmount) setPaymentAmount(draft.paymentAmount);
    if (PAYMENTS.some((p) => p.id === draft.paymentMeans)) {
      setPaymentMeans(draft.paymentMeans as (typeof PAYMENTS)[number]["id"]);
    }
    if (draft.unusedReason) setUnusedReason(draft.unusedReason);
    if (draft.photoUris.length) setPhotoUris(draft.photoUris.slice(0, MAX_PHOTOS));
  }, [items]);

  // Persist the draft (debounced) so a kill loses nothing.
  const draftSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!jobId || !finishStateReady || !itemsInitializedRef.current) return;
    if (storedFinishRef.current?.draft && !draftAppliedRef.current) return;
    if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
    draftSaveTimer.current = setTimeout(() => {
      const draft: FinishDraft = {
        quantities: Object.fromEntries(
          items.map((it) => [it.id, it.quantityActual ?? null])
        ),
        remarks,
        paymentAmount,
        paymentMeans,
        unusedReason,
        photoUris,
      };
      void saveFinishDraft(jobId, draft).catch(() => {});
    }, 800);
    return () => {
      if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
    };
  }, [jobId, finishStateReady, items, remarks, paymentAmount, paymentMeans, unusedReason, photoUris]);

  const billingSummary = useMemo(() => {
    return calculateJobBilling(jobQuery.data ?? {}, items);
  }, [items, jobQuery.data]);

  // FOC / office-collected jobs: technician collects nothing (cash entry hidden, server enforces too)
  const collects = technicianCollects(jobQuery.data);
  const numericReceived = Number(paymentAmount) || 0;
  const paymentDiff = numericReceived - billingSummary.netTotal;

  const mutation = useMutation({
    mutationFn: async () => {
      if (photoUris.length === 0) {
        throw new Error("Add at least one proof photo of the finished work.");
      }
      // Audit F1 ordering: EVERYTHING that can fail without side effects
      // runs first (quantity validation, photo size checks, service-qty
      // validation). The old order returned leftover stock line-by-line
      // BEFORE the photos were validated — a "photo too large" throw (or a
      // failed complete) then made the technician retry, and the retry
      // returned the same leftover quantities to stock a SECOND time.
      const leftoverLines: Array<{ it: JobItem; line: ReturnType<typeof parseJobLine>; unused: number }> = [];
      for (const it of items) {
        const line = parseJobLine(it);
        if (line.isService) continue;
        const planned = Number(it.quantityPlanned ?? 0);
        const actual = Number(it.quantityActual ?? 0);
        if (!Number.isFinite(actual) || actual < 0 || actual > planned) {
          throw new Error(`${line.title}: used quantity must be between 0 and ${planned}.`);
        }
        const unused = Math.max(0, planned - actual);
        if (unused > 0) leftoverLines.push({ it, line, unused });
      }
      const hasUnused = leftoverLines.length > 0;
      if (hasUnused) {
        if (!employee?.id) throw new Error("Not signed in");
        if (!unusedReason.trim()) {
          throw new Error("Say why leftover parts weren’t used");
        }
      }

      // Photo sizes validated here (no side effects); the files
      // themselves are uploaded later, just before the complete call.
      await assertPhotoSizes(photoUris);

      // Service quantities are mandatory and must be > 0 (decimals allowed).
      for (const it of items) {
        const line = parseJobLine(it);
        if (!line.isService || line.isEquipment) continue;
        const qty = Number(it.quantityActual ?? it.quantityPlanned ?? 0);
        if (!Number.isFinite(qty) || qty <= 0) {
          throw new Error(`${line.title}: quantity is required and must be greater than 0.`);
        }
      }

      // Side effects start here. Each stock-return line carries its own
      // derived idempotency key and is recorded in returnedLinesRef the
      // moment it succeeds (or queues offline with the key stored on the
      // queue row), so a retry of this submit skips lines already done.
      // Hardening C5: the session is ALSO persisted to SQLite before the
      // first side effect and after every returned line — the refs alone
      // died with the process when Android killed the app mid-Finish.
      const submitKey = getSubmitKey();
      await saveFinishSession(jobId!, {
        submitKey,
        returnedLineIds: [...returnedLinesRef.current],
      }).catch(() => {});
      for (const { it, line, unused } of leftoverLines) {
        if (returnedLinesRef.current.has(it.id)) continue;
        const unitLabel = line.unit ? ` ${line.unit}` : "";
        await returnJobStock(
          jobId!,
          {
            technicianId: employee!.id,
            item: `${line.title} [Unused: ${unused}${unitLabel} — ${unusedReason.trim()}]`,
            qtyReturned: unused,
            // ERP resolves the warehouse product from this line's "(SKU)" (required to restock)
            jobItemId: it.id,
          },
          `${submitKey}:return:${it.id}`
        );
        returnedLinesRef.current.add(it.id);
        void saveFinishSession(jobId!, {
          submitKey,
          returnedLineIds: [...returnedLinesRef.current],
        }).catch(() => {});
      }

      // Sync any newly added local services to ERP — and REMAP their local
      // `srv_local_…` ids to the real JobItem ids the ERP created. Without
      // this, the complete payload below still carried the local ids, the
      // ERP could not match the newly added service line in actualItems,
      // and Submit failed with "Missing actual quantity for item …".
      let effectiveItems = items;
      const newLocalServices = items.filter((it) => it.id.startsWith("srv_local_"));
      if (newLocalServices.length > 0) {
        const added = await addJobServices(
          jobId!,
          newLocalServices.map((it) => ({
            description: it.name || it.description || "Service",
            quantity: Number(it.quantityActual ?? it.quantityPlanned ?? 1),
            unitRate: Number(it.unitRate ?? it.unitPrice ?? 0),
          })),
          actor,
          `${submitKey}:addsvc`
        );
        const addedRows: Array<{ id?: string; description?: string }> = Array.isArray(added)
          ? (added as Array<{ id?: string; description?: string }>)
          : added
            ? [added as { id?: string; description?: string }]
            : [];
        const idMap = new Map<string, string>();
        newLocalServices.forEach((it, i) => {
          const realId = addedRows[i]?.id;
          if (realId) idMap.set(it.id, realId);
        });
        if (idMap.size < newLocalServices.length) {
          // Fallback: re-read the job and match the unmapped local services
          // to the server lines that are not already represented locally.
          const fresh = await fetchJob(jobId!);
          const knownIds = new Set(items.filter((it) => !it.id.startsWith("srv_local_")).map((it) => it.id));
          const freshRows = (fresh.items ?? []).filter((r) => !knownIds.has(r.id));
          for (const it of newLocalServices) {
            if (idMap.has(it.id)) continue;
            const desc = (it.description || "").replace(/^\[Service\]\s*/i, "").trim().toLowerCase();
            const match =
              freshRows.find((r) => (r.description || "").trim().toLowerCase().includes(desc) && desc.length > 0) ??
              freshRows.shift();
            if (match) idMap.set(it.id, match.id);
          }
        }
        if (idMap.size > 0) {
          effectiveItems = items.map((it) =>
            idMap.has(it.id) ? { ...it, id: idMap.get(it.id)! } : it
          );
          setItems(effectiveItems);
        }
      }

      // Audit P8: upload the proof photos as FILES (in parallel) and
      // send only the returned URLs with the completion — no base64 in
      // the payload, no multi-MB JSON.stringify on the JS thread.
      // Uploads are cached per photo for this session, so a retry after
      // a partial failure doesn't re-upload. If the network is down,
      // the completion queues with the LOCAL photo URIs stored on the
      // queued row (completionDetails.photoUris) and the sync drain
      // uploads them at replay time — a photo is never silently dropped
      // and never falls back to embedding base64. A server rejection
      // (too large / wrong type) fails the submit honestly here.
      let photos: string[] = [];
      let pendingPhotoUris: string[] | undefined;
      try {
        photos = await Promise.all(
          photoUris.map(async (uri) => {
            const cached = uploadedPhotosRef.current.get(uri);
            if (cached) return cached;
            const url = await uploadJobPhoto(uri);
            uploadedPhotosRef.current.set(uri, url);
            return url;
          })
        );
      } catch (e) {
        if (!isNetworkFailure(e)) throw e;
        pendingPhotoUris = [...photoUris];
        photos = [];
      }

      return transitionJob(jobId!, {
        action: "complete",
        actualItems: effectiveItems.map((it) => {
          const line = parseJobLine(it);
          return {
            id: it.id,
            description: it.description,
            quantityActual: line.isService
              ? Number(it.quantityActual ?? it.quantityPlanned ?? 1)
              : Number(it.quantityActual ?? 0),
            unitRate: line.isEquipment ? 0 : Number(it.unitRate ?? it.unitPrice ?? 0),
          };
        }),
        completionDetails: {
          workingRemarks: remarks,
          paymentMeans: collects ? paymentMeans : "unmarked",
          paymentAmount:
            !collects || paymentMeans === "unmarked" ? 0 : Number(paymentAmount) || 0,
          paymentNotes: "",
          unusedReason: hasUnused ? unusedReason.trim() : undefined,
          photos,
          // Only present when the submit is queueing offline: the drain
          // uploads these local files and replaces them with URLs
          // before the payload reaches the ERP (audit P8).
          ...(pendingPhotoUris ? { photoUris: pendingPhotoUris } : {}),
          technicianEmployeeId: employee?.id,
        },
        actor: actor,
        technicianId: employee?.id,
      }, `${submitKey}:complete`);
    },
    onSuccess: (data) => {
      // Hardening C5/C16: the submit is durably recorded server-side (or
      // queued with its key) — the persisted session + draft and the
      // copied photo files have served their purpose.
      if (jobId) {
        void clearFinishState(jobId);
        void deleteFinishDraftFiles(jobId);
      }
      qc.invalidateQueries({ queryKey: ["job", jobId] });
      qc.invalidateQueries({ queryKey: ["jobs"] });
      if (isQueuedOfflineResult(data)) {
        toast(
          "Offline — job completion queued, not submitted yet. It will send when you reconnect.",
          "error"
        );
        router.back();
        return;
      }
      toast(
        `Job finished · ${photoUris.length} photo${photoUris.length === 1 ? "" : "s"} saved`,
        "success"
      );
      router.back();
    },
    onError: (e: Error) => {
      // One message only (QA D5): the modal must be acknowledged;
      // a toast with the same text behind it was duplicate feedback.
      Alert.alert("Couldn't finish", e.message);
    },
  });

  async function addFromCamera() {
    if (photoUris.length >= MAX_PHOTOS) {
      Alert.alert("Photo limit", `You can attach up to ${MAX_PHOTOS} photos.`);
      return;
    }
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Camera blocked", "Allow camera access to take job photos.");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.45,
      allowsEditing: false,
    });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    void haptic.press();
    const durable = await persistFinishPhoto(jobId!, result.assets[0].uri);
    setPhotoUris((prev) => [...prev, durable].slice(0, MAX_PHOTOS));
  }

  async function addFromLibrary() {
    if (photoUris.length >= MAX_PHOTOS) {
      Alert.alert("Photo limit", `You can attach up to ${MAX_PHOTOS} photos.`);
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Photos blocked", "Allow photo access to attach job pictures.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.45,
      allowsMultipleSelection: true,
      selectionLimit: MAX_PHOTOS - photoUris.length,
    });
    if (result.canceled || !result.assets?.length) return;
    void haptic.press();
    const durable: string[] = [];
    for (const asset of result.assets) {
      durable.push(await persistFinishPhoto(jobId!, asset.uri));
    }
    setPhotoUris((prev) => [...prev, ...durable].slice(0, MAX_PHOTOS));
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
      keyboardShouldPersistTaps="handled"
    >
      <ScreenHeader
        title="Finish job"
        subtitle="Add proof photos, payment, then submit."
      />

      {jobQuery.isLoading ? (
        <LoadingCards label="Loading latest job…" count={2} />
      ) : jobQuery.isError ? (
        <View style={{ marginBottom: space.lg }}>
          <InlineBanner
            title="Couldn't load the latest job"
            detail="Your parts list may be out of date. Refresh before finishing."
            tone="error"
          />
          <Button title="Try again" variant="secondary" onPress={() => void jobQuery.refetch()} />
        </View>
      ) : null}

      <Text style={{ color: colors.textDim, marginBottom: space.sm, ...type.label }}>
        Proof of work photos
      </Text>
      <Text style={{ color: colors.textMuted, marginBottom: space.md, ...type.subtitle }}>
        Take clear pictures of the finished work. They will be attached to this job.
      </Text>

      <View testID="finish-photos" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginBottom: space.md }}>
        {photoUris.map((uri) => (
          <View key={uri} style={{ width: 88, height: 88 }}>
            <Image
              source={{ uri }}
              style={{
                width: 88,
                height: 88,
                borderRadius: radius.md,
                backgroundColor: colors.surface,
              }}
            />
            <PressableScale
              onPress={() => {
                void haptic.select();
                setPhotoUris((prev) => prev.filter((u) => u !== uri));
                // Hardening C16: a removed photo's copied draft file goes
                // too — orphaned copies must not accumulate on a
                // low-storage phone.
                if (jobId && uri.startsWith(finishDraftDir(jobId))) {
                  void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
                }
              }}
              style={{
                position: "absolute",
                top: 0,
                right: 0,
                width: tapMin,
                height: tapMin,
                borderRadius: 24,
                backgroundColor: "rgba(0,0,0,0.7)",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <X size={icon.inline} strokeWidth={2.6} color="#fff" />
            </PressableScale>
          </View>
        ))}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginBottom: space.xl }}>
        <Button
          title="Take photo"
          variant="secondary"
          size="md"
          icon={<Camera size={icon.control} strokeWidth={icon.stroke} color={colors.text} />}
          onPress={() => void addFromCamera()}
          style={{ flexGrow: 1, flexBasis: 130 }}
        />
        <Button
          title="From gallery"
          variant="secondary"
          size="md"
          icon={<ImagePlus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />}
          onPress={() => void addFromLibrary()}
          style={{ flex: 1 }}
        />
      </View>

      {/* Services Performed Section */}
      <View testID="finish-services" style={{ marginBottom: layout.section }}>
        <SectionHeader first title="Services performed" subtitle="Verify quantities, or add services before finishing. Rates are set by the office and cannot be changed in the field." />

        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Add service from ERP"
          onPress={() => {
            void haptic.tap();
            openServicePicker();
          }}
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: space.sm,
            backgroundColor: "#2563EB",
            borderWidth: 1.5,
            borderColor: "#3B82F6",
            borderRadius: radius.md,
            paddingVertical: space.md,
            paddingHorizontal: space.lg,
            minHeight: 54,
            marginBottom: layout.stack,
          }}
        >
          <Plus size={icon.control} strokeWidth={2.6} color="#FFFFFF" />
          <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "800" }}>
            Add service from ERP
          </Text>
        </PressableScale>

        {items.filter((it) => parseJobLine(it).isService && !parseJobLine(it).isEquipment).length === 0 ? (
          <EmptyState
            icon={<Wrench size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />}
            title="No billable services yet"
            message="Tap Add service from ERP above to include the work done."
          />
        ) : (
          items
            .filter((it) => parseJobLine(it).isService && !parseJobLine(it).isEquipment)
            .map((it) => {
              const line = parseJobLine(it);
              const qty = Number(it.quantityActual ?? it.quantityPlanned ?? 1);
              const rate = Number(it.unitRate ?? it.unitPrice ?? 0);
              const pendingRateChange = (jobQuery.data?.rateChangeRequests ?? []).find(
                (r) => r.jobItemId === it.id && r.status === "pending"
              );
              const rateChangeOpen = rateChangeOpenId === it.id;
              return (
                <View
                  key={it.id}
                  style={{
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: radius.lg,
                    padding: layout.rowPadding,
                    marginBottom: layout.stack,
                    gap: space.sm,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <Text style={{ color: colors.text, fontWeight: "700", flex: 1, fontSize: 14 }}>
                      {line.title}
                    </Text>

                  </View>

                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: space.md }}>
                    {/* Rate is READ-ONLY: it is the ERP tariff rate snapshotted
                        onto the job line. The ERP ignores any rate sent with
                        completion (completeJob accepts quantities only), so an
                        editable field here let the technician quote/collect a
                        total the ERP would never bill — the hisaab then never
                        matched. Rate changes go through the office. */}
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text style={{ color: colors.textDim, fontSize: 13 }}>Rate:</Text>
                      <Text style={{ color: colors.text, fontSize: 14, fontWeight: "700" }}>
                        {formatMoney(rate)}
                      </Text>
                    </View>

                    {/* Quantity controls */}
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text style={{ color: colors.textDim, fontSize: 13 }}>Qty:</Text>
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel="Decrease service quantity"
                        onPress={() => {
                          void haptic.select();
                          const next = Math.max(1, qty - 1);
                          setItems((prev) =>
                            prev.map((row) => (row.id === it.id ? { ...row, quantityActual: next, quantityPlanned: next } : row))
                          );
                        }}
                        style={{
                          width: tapMin,
                          height: tapMin,
                          borderRadius: radius.sm,
                          backgroundColor: colors.surfaceElevated,
                          borderWidth: 1,
                          borderColor: colors.border,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Minus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
                      </PressableScale>

                      <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14, minWidth: 28, textAlign: "center", fontVariant: ["tabular-nums"] }}>
                        {qty}
                      </Text>

                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel="Increase service quantity"
                        onPress={() => {
                          void haptic.select();
                          const next = qty + 1;
                          setItems((prev) =>
                            prev.map((row) => (row.id === it.id ? { ...row, quantityActual: next, quantityPlanned: next } : row))
                          );
                        }}
                        style={{
                          width: tapMin,
                          height: tapMin,
                          borderRadius: radius.sm,
                          backgroundColor: colors.surfaceElevated,
                          borderWidth: 1,
                          borderColor: colors.border,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Plus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
                      </PressableScale>
                    </View>

                    {/* Line total */}
                    <Text maxFontSizeMultiplier={1.25} style={{ color: colors.focus, fontWeight: "800", fontSize: 14, lineHeight: 20, textAlign: "right", fontVariant: ["tabular-nums"] }}>
                      {formatMoney(rate * qty)}
                    </Text>
                  </View>

                  {/* Rate-change proposal: rates stay read-only above; this
                      asks the office to approve a different rate. */}
                  {pendingRateChange ? (
                    <View
                      style={{
                        alignSelf: "flex-start",
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: radius.sm,
                        backgroundColor: colors.primaryMuted,
                        borderWidth: 1,
                        borderColor: colors.primary,
                      }}
                    >
                      <Text style={{ color: colors.focus, fontSize: 12.5, lineHeight: 17, fontWeight: "800" }}>
                        Rate change requested: {formatMoney(pendingRateChange.proposedRate)} — waiting for office
                      </Text>
                    </View>
                  ) : rateChangeOpen ? (
                    <View style={{ gap: 8 }}>
                      <Text style={{ color: colors.textDim, fontSize: 13, fontWeight: "600" }}>
                        Proposed rate (PKR)
                      </Text>
                      <TextField
                        value={rateChangeRate}
                        onChangeText={setRateChangeRate}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={colors.placeholder}
                        style={[field, { minHeight: 54 }]}
                        error={rateChangeError || undefined}
                      />
                      <TextField
                        value={rateChangeNote}
                        onChangeText={setRateChangeNote}
                        placeholder="Why should the rate change? (required)"
                        placeholderTextColor={colors.placeholder}
                        style={[field, { minHeight: 52 }]}
                      />
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                        <PressableScale
                          accessibilityRole="button"
                          accessibilityLabel="Submit rate change request"
                          disabled={rateChangeSubmitting}
                          onPress={() => void submitRateChange(it.id, rate)}
                          style={{
                            minHeight: tapMin,
                            justifyContent: "center",
                            paddingHorizontal: space.lg,
                            paddingVertical: space.sm,
                            borderRadius: radius.md,
                            backgroundColor: colors.primary,
                            opacity: rateChangeSubmitting ? 0.6 : 1,
                          }}
                        >
                          <Text style={{ color: "#fff", fontSize: 13, fontWeight: "800" }}>
                            {rateChangeSubmitting ? "Sending…" : "Submit"}
                          </Text>
                        </PressableScale>
                        <PressableScale
                          accessibilityRole="button"
                          accessibilityLabel="Cancel rate change request"
                          disabled={rateChangeSubmitting}
                          onPress={() => {
                            void haptic.select();
                            setRateChangeOpenId(null);
                            setRateChangeError("");
                          }}
                          style={{
                            minHeight: tapMin,
                            justifyContent: "center",
                            paddingHorizontal: space.lg,
                            paddingVertical: space.sm,
                            borderRadius: radius.md,
                            backgroundColor: colors.surfaceElevated,
                            borderWidth: 1,
                            borderColor: colors.border,
                          }}
                        >
                          <Text style={{ color: colors.textDim, fontSize: 13, fontWeight: "700" }}>
                            Cancel
                          </Text>
                        </PressableScale>
                      </View>
                    </View>
                  ) : (
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel="Request rate change"
                      onPress={() => openRateChangeForm(it.id, rate)}
                      style={{ alignSelf: "flex-start", minHeight: tapMin, justifyContent: "center", paddingHorizontal: space.sm }}
                    >
                      <Text style={{ color: colors.focus, fontSize: 14, fontWeight: "800" }}>
                        Request rate change
                      </Text>
                    </PressableScale>
                  )}
                </View>
              );
            })
        )}
      </View>

      {items.filter((it) => !parseJobLine(it).isService).length > 0 && (
        <View testID="finish-parts" style={{ marginBottom: layout.section }}>
          <SectionHeader first title="Parts used" subtitle="Confirm actual quantity of materials used on this job." />
          {items
            .filter((it) => !parseJobLine(it).isService)
            .map((it) => {
              const line = parseJobLine(it);
              return (
                <View
                  key={it.id}
                  style={{
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: radius.lg,
                    padding: layout.rowPadding,
                    marginBottom: layout.stack,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md, flexWrap: "wrap" }}>
                    <Text style={{ color: colors.text, fontWeight: "700", flex: 1, minWidth: 140, fontSize: 15, lineHeight: 21 }}>{line.title}</Text>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      {line.unitRate != null ? (
                        <Text style={{ color: colors.focus, fontWeight: "800", fontSize: 14, lineHeight: 20, fontVariant: ["tabular-nums"] }}>
                          {formatMoney(line.unitRate)} / unit
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: space.sm, flexWrap: "wrap", gap: space.md }}>
                    <View style={{ minWidth: 120 }}>
                      <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                        Planned: {it.quantityPlanned ?? 0}
                      </Text>
                      <Text style={{ color: colors.text, fontWeight: "700", fontSize: 13, marginTop: 2 }}>
                        Line: {formatMoney(line.lineTotal)}
                      </Text>
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text style={{ color: colors.textDim, fontSize: 13 }}>Used:</Text>
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel="Decrease used quantity"
                        onPress={() => {
                          void haptic.select();
                          const planned = Number(it.quantityPlanned ?? 0);
                          const cur = Number(it.quantityActual ?? 0);
                          const next = Math.max(0, cur - 1);
                          setItems((prev) =>
                            prev.map((row) => (row.id === it.id ? { ...row, quantityActual: next } : row))
                          );
                        }}
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: radius.sm,
                          backgroundColor: colors.surfaceElevated,
                          borderWidth: 1,
                          borderColor: colors.border,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Minus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
                      </PressableScale>

                      <TextField
                        keyboardType="decimal-pad"
                        value={String(it.quantityActual ?? 0)}
                        onChangeText={(t) => {
                          const planned = Number(it.quantityPlanned ?? 0);
                          const raw = Number(t.replace(/[^0-9.]/g, "")) || 0;
                          const next = Math.min(planned, Math.max(0, raw));
                          setItems((prev) =>
                            prev.map((row) => (row.id === it.id ? { ...row, quantityActual: next } : row))
                          );
                        }}
                        style={[field, { width: 64, minHeight: 48, paddingVertical: 8, textAlign: "center", fontWeight: "700" }]}
                      />

                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel="Increase used quantity"
                        onPress={() => {
                          void haptic.select();
                          const planned = Number(it.quantityPlanned ?? 0);
                          const cur = Number(it.quantityActual ?? 0);
                          const next = Math.min(planned, cur + 1);
                          setItems((prev) =>
                            prev.map((row) => (row.id === it.id ? { ...row, quantityActual: next } : row))
                          );
                        }}
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: radius.sm,
                          backgroundColor: colors.surfaceElevated,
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

                  {/* Quick buttons None / All */}
                  {Number(it.quantityPlanned ?? 0) > 0 && (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, justifyContent: "flex-end", marginTop: space.sm }}>
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel="Set used to 0"
                        onPress={() => {
                          void haptic.select();
                          setItems((prev) =>
                            prev.map((row) => (row.id === it.id ? { ...row, quantityActual: 0 } : row))
                          );
                        }}
                        style={{
                          minHeight: tapMin,
                          justifyContent: "center",
                          paddingHorizontal: space.md,
                          paddingVertical: space.sm,
                          borderRadius: radius.sm,
                          backgroundColor: (it.quantityActual ?? 0) === 0 ? colors.primaryMuted : colors.surfaceElevated,
                          borderWidth: 1,
                          borderColor: (it.quantityActual ?? 0) === 0 ? colors.primary : colors.border,
                        }}
                      >
                        <Text style={{ color: (it.quantityActual ?? 0) === 0 ? colors.primary : colors.textDim, fontSize: 13, lineHeight: 18, fontWeight: "800" }}>
                          None (0)
                        </Text>
                      </PressableScale>

                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel={`Set used to all ${it.quantityPlanned}`}
                        onPress={() => {
                          void haptic.select();
                          setItems((prev) =>
                            prev.map((row) => (row.id === it.id ? { ...row, quantityActual: it.quantityPlanned } : row))
                          );
                        }}
                        style={{
                          minHeight: tapMin,
                          justifyContent: "center",
                          paddingHorizontal: space.md,
                          paddingVertical: space.sm,
                          borderRadius: radius.sm,
                          backgroundColor: it.quantityActual === it.quantityPlanned ? colors.primaryMuted : colors.surfaceElevated,
                          borderWidth: 1,
                          borderColor: it.quantityActual === it.quantityPlanned ? colors.primary : colors.border,
                        }}
                      >
                        <Text style={{ color: it.quantityActual === it.quantityPlanned ? colors.primary : colors.textDim, fontSize: 13, lineHeight: 18, fontWeight: "800" }}>
                          All ({it.quantityPlanned})
                        </Text>
                      </PressableScale>
                    </View>
                  )}
                </View>
              );
            })}
          <Text
            style={{
              color:
                items.some(
                  (it) =>
                    !parseJobLine(it).isService &&
                    Number(it.quantityPlanned ?? 0) - Number(it.quantityActual ?? 0) > 0
                ) && !unusedReason.trim()
                  ? colors.high
                  : colors.textDim,
              marginTop: 6,
              marginBottom: 6,
              fontWeight: "700",
              fontSize: 14,
            }}
          >
            Leftover parts reason{" "}
            {items.some(
              (it) =>
                !parseJobLine(it).isService &&
                Number(it.quantityPlanned ?? 0) - Number(it.quantityActual ?? it.quantityPlanned ?? 0) > 0
            ) && !unusedReason.trim()
              ? "* (Required)"
              : "(if any)"}
          </Text>
          <TextField
            value={unusedReason}
            onChangeText={setUnusedReason}
            placeholder="e.g. Returned to store / not needed"
            placeholderTextColor={colors.placeholder}
            style={field}
          />
        </View>
      )}

      {/* Money to Collect Section */}
      <View
        testID="finish-money"
        style={{
          backgroundColor: colors.surfaceElevated,
          borderRadius: radius.lg,
          borderWidth: 1.5,
          borderColor: colors.primary,
          padding: layout.cardPadding,
          marginBottom: layout.section,
          gap: space.md,
        }}
      >
        {/* Header: Title + Big Net Amount */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: radius.md,
              flexShrink: 0,
              backgroundColor: "rgba(16, 185, 129, 0.15)",
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
              borderColor: "rgba(16, 185, 129, 0.3)",
            }}
          >
            <Banknote size={icon.row} strokeWidth={icon.stroke} color={colors.success} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: colors.textDim, fontWeight: "800", fontSize: 12.5, lineHeight: 17, letterSpacing: 0.8, textTransform: "uppercase" }}>
              {collects ? "Money to Collect" : "Money to Collect (none)"}
            </Text>
            <Text style={{ color: colors.text, fontWeight: "900", fontSize: 24, lineHeight: 30, marginTop: 2, fontVariant: ["tabular-nums"] }}>
              {formatMoney(collects ? billingSummary.netTotal : 0)}
            </Text>
          </View>
        </View>

        {/* Breakdown */}
        <View
          style={{
            backgroundColor: colors.surface,
            borderRadius: radius.md,
            padding: space.md,
            gap: space.sm,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
            <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20, flex: 1 }}>Materials (Parts used)</Text>
            <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontWeight: "700", fontSize: 14, lineHeight: 20, textAlign: "right", fontVariant: ["tabular-nums"] }}>
              {formatMoney(billingSummary.materialsTotal)}
            </Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
            <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20, flex: 1 }}>Services & Labor</Text>
            <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontWeight: "700", fontSize: 14, lineHeight: 20, textAlign: "right", fontVariant: ["tabular-nums"] }}>
              {formatMoney(billingSummary.servicesTotal)}
            </Text>
          </View>
          {billingSummary.discountsTotal > 0 && (
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
              <Text style={{ color: "#FBBF24", fontSize: 14, fontWeight: "600" }}>Approved Discount</Text>
              <Text style={{ color: "#FBBF24", fontWeight: "700", fontSize: 14 }}>
                - {formatMoney(billingSummary.discountsTotal)}
              </Text>
            </View>
          )}
          {/* B5: discount lives at the finish stage — request it here, while
              finishing, not from the job screen during the work. */}
          {!jobQuery.data?.isFoc ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Ask for discount"
              onPress={() => {
                void haptic.tap();
                router.push({
                  pathname: "/jobs/discount-modal",
                  params: { jobId: jobId! },
                });
              }}
              style={{
                alignSelf: "flex-start",
                minHeight: tapMin,
                justifyContent: "center",
                paddingHorizontal: space.lg,
                paddingVertical: space.sm,
                borderRadius: radius.sm,
                backgroundColor: "rgba(251, 191, 36, 0.12)",
                borderWidth: 1,
                borderColor: "#FBBF24",
              }}
            >
              <Text style={{ color: "#FBBF24", fontWeight: "800", fontSize: 14 }}>
                Ask for discount
              </Text>
            </PressableScale>
          ) : null}
          {billingSummary.taxAmount > 0 && (
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
              <Text style={{ color: colors.textMuted, fontSize: 14, fontWeight: "600" }}>{billingSummary.taxLabel}</Text>
              <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontWeight: "700", fontSize: 14, lineHeight: 20, textAlign: "right", fontVariant: ["tabular-nums"] }}>
                {billingSummary.taxInclusive ? "" : "+ "}{formatMoney(billingSummary.taxAmount)}
              </Text>
            </View>
          )}
          <View style={{ height: 1, backgroundColor: colors.divider, marginVertical: space.xs }} />
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14 }}>Total Expected Bill</Text>
            <Text style={{ color: colors.text, fontWeight: "900", fontSize: 16 }}>
              {formatMoney(billingSummary.netTotal)}
            </Text>
          </View>
        </View>

        {!collects ? (
          <InlineBanner
            title={noCollectionCopy(jobQuery.data).title}
            detail={noCollectionCopy(jobQuery.data).detail}
            tone="info"
          />
        ) : (
        <>
        {/* Quick Fill Button */}
        {billingSummary.netTotal > 0 && (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Collect full ${formatMoney(billingSummary.netTotal)}`}
            onPress={() => {
              void haptic.press();
              setPaymentAmount(String(billingSummary.netTotal));
              if (paymentMeans === "unmarked") setPaymentMeans("cash");
            }}
            style={{
              backgroundColor: colors.primary,
              paddingVertical: 12,
              paddingHorizontal: 16,
              borderRadius: radius.md,
              alignItems: "center",
              justifyContent: "center",
              minHeight: 52,
            }}
          >
            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 14 }}>
              Collect Full {formatMoney(billingSummary.netTotal)}
            </Text>
          </PressableScale>
        )}

        <Text style={{ color: colors.textDim, marginTop: 4, fontWeight: "700", fontSize: 14 }}>
          Payment method
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {PAYMENTS.map((p) => (
            <View key={p.id} style={{ flexGrow: 1, flexBasis: "46%" }}>
              <Chip
                label={p.label}
                selected={paymentMeans === p.id}
                onPress={() => {
                  void haptic.select();
                  setPaymentMeans(p.id);
                }}
              />
            </View>
          ))}
        </View>

        {paymentMeans !== "unmarked" && (
          <View style={{ marginTop: 4 }}>
            <Text style={{ color: colors.textDim, marginBottom: 6, fontWeight: "600", fontSize: 14 }}>
              Amount received (PKR)
            </Text>
            <TextField
              value={paymentAmount}
              onChangeText={setPaymentAmount}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={colors.placeholder}
              style={[field, { fontSize: 20, fontWeight: "800", backgroundColor: colors.surface }]}
            />
          </View>
        )}

        {/* Live Balance / Payment feedback */}
        <View
          style={{
            padding: 12,
            borderRadius: 10,
            backgroundColor:
              paymentMeans === "unmarked"
                ? colors.surface
                : paymentDiff === 0 && numericReceived > 0
                  ? "rgba(16, 185, 129, 0.15)"
                  : paymentDiff < 0
                    ? "rgba(245, 158, 11, 0.12)"
                    : colors.surface,
            borderWidth: 1,
            borderColor:
              paymentMeans === "unmarked"
                ? colors.border
                : paymentDiff === 0 && numericReceived > 0
                  ? colors.success
                  : paymentDiff < 0
                    ? colors.high
                    : colors.border,
          }}
        >
          {paymentMeans === "unmarked" ? (
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              Customer not paying now · Uncollected balance: {formatMoney(billingSummary.netTotal)}
            </Text>
          ) : paymentDiff === 0 && numericReceived > 0 ? (
            <Text style={{ color: colors.success, fontWeight: "800", fontSize: 14 }}>
              ✓ Full payment collected ({formatMoney(numericReceived)})
            </Text>
          ) : paymentDiff < 0 ? (
            <Text style={{ color: colors.high, fontWeight: "700", fontSize: 14 }}>
              ⚠️ Partial collection: {formatMoney(numericReceived)} · Remaining balance: {formatMoney(Math.abs(paymentDiff))}
            </Text>
          ) : paymentDiff > 0 ? (
            <Text style={{ color: colors.primary, fontWeight: "700", fontSize: 14 }}>
              ℹ️ Received: {formatMoney(numericReceived)} · Return change: {formatMoney(paymentDiff)}
            </Text>
          ) : (
            <Text style={{ color: colors.textDim, fontSize: 13 }}>
              Enter the amount collected from customer
            </Text>
          )}
        </View>
        </>
        )}
      </View>

      <Text style={{ color: colors.textDim, marginBottom: 6, fontWeight: "700" }}>
        What did you do?
      </Text>
      <TextField
        value={remarks}
        onChangeText={setRemarks}
        multiline
        style={[field, { minHeight: 88, textAlignVertical: "top" }]}
        placeholderTextColor={colors.placeholder}
        placeholder="Short note for the office"
      />

      <Button
        testID="finish-submit"
        title={
          photoUris.length
            ? `Submit & close · ${photoUris.length} photo${photoUris.length === 1 ? "" : "s"}`
            : "Add a photo to submit"
        }
        loading={mutation.isPending}
        style={{ marginTop: 22 }}
        onPress={() => {
          if (!remarks.trim()) {
            Alert.alert("Add a short work note", "Please write a brief summary of what work was completed.");
            return;
          }
          const hasLeftover = items.some((it) => {
            const line = parseJobLine(it);
            if (line.isService) return false;
            const planned = Number(it.quantityPlanned ?? 0);
            const actual = Number(it.quantityActual ?? 0);
            return planned - actual > 0;
          });
          if (hasLeftover && !unusedReason.trim()) {
            Alert.alert(
              "Leftover reason required",
              "You have unused parts. Please state why they were not used before submitting."
            );
            return;
          }
          if (collects && paymentMeans !== "unmarked" && !paymentAmount) {
            Alert.alert("Enter amount received", "Or choose “No payment”.");
            return;
          }
          if (
            collects &&
            paymentMeans !== "unmarked" &&
            (!Number.isFinite(Number(paymentAmount)) || Number(paymentAmount) < 0 || (billingSummary.netTotal > 0 && Number(paymentAmount) <= 0))
          ) {
            Alert.alert("Check the amount", "Enter a valid payment amount greater than zero, or select “No payment”.");
            return;
          }
          if (photoUris.length === 0) {
            // Proof photo is mandatory (ERP rejects completion without one)
            Alert.alert(
              "Photo required",
              "Take or attach at least one proof photo of the finished work before submitting."
            );
            return;
          }
          mutation.mutate();
        }}
        disabled={photoUris.length === 0 || jobQuery.isLoading || jobQuery.isError}
      />

      {/* ERP Service Selection Modal */}
      <Modal
        visible={showServicePicker}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setShowServicePicker(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.background, paddingHorizontal: layout.screen, paddingTop: 50, paddingBottom: space.xl }}>
          {/* Header */}
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: space.lg, gap: space.md }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: colors.text, fontSize: 20, lineHeight: 26, fontWeight: "900" }}>Select services</Text>
              <Text style={{ color: colors.textDim, fontSize: 14, marginTop: 2 }}>From Workman ERP Catalog</Text>
            </View>
            <PressableScale
              onPress={() => setShowServicePicker(false)}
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

          {/* Search bar */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: space.sm,
              backgroundColor: colors.input,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: colors.border,
              paddingHorizontal: space.md,
              paddingVertical: space.xs,
              marginBottom: space.lg,
              minHeight: 54,
            }}
          >
            <Search size={icon.control} strokeWidth={icon.stroke} color={colors.textDim} />
            <TextField
              value={serviceSearch}
              onChangeText={setServiceSearch}
              placeholder="Search labor / service..."
              placeholderTextColor={colors.placeholder}
              style={{ flex: 1, color: colors.text, fontSize: 15 }}
            />
            {serviceSearch.length > 0 && (
              <PressableScale accessibilityLabel="Clear service search" onPress={() => setServiceSearch("")} style={{ width: tapMin, height: tapMin, alignItems: "center", justifyContent: "center" }}>
                <X size={icon.control} strokeWidth={icon.stroke} color={colors.textDim} />
              </PressableScale>
            )}
          </View>

          {/* List */}
          {catalogQuery.isLoading ? (
            <View style={{ flex: 1, paddingTop: space.md }}>
              <LoadingCards label="Loading ERP services…" count={3} />
            </View>
          ) : (
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
              {((catalogQuery.data ?? []).filter((svc) => {
                const q = serviceSearch.trim().toLowerCase();
                if (!q) return true;
                return (svc.name || "").toLowerCase().includes(q) || (svc.sku || "").toLowerCase().includes(q);
              })).length === 0 ? (
                catalogQuery.isError ? (
                  <>
                    <InlineBanner title="Couldn't load ERP services" detail="Check your connection, then try again." tone="error" />
                    <Button title="Try again" variant="secondary" onPress={() => void catalogQuery.refetch()} />
                  </>
                ) : (
                  <EmptyState
                    icon={<Wrench size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />}
                    title="No services found"
                    message={serviceSearch ? `Nothing matches “${serviceSearch}”. Try a shorter search.` : "No services are available in the ERP catalog yet."}
                    actionTitle={serviceSearch ? "Clear search" : undefined}
                    onAction={serviceSearch ? () => setServiceSearch("") : undefined}
                  />
                )
              ) : (
                (catalogQuery.data ?? [])
                  .filter((svc) => {
                    const q = serviceSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (svc.name || "").toLowerCase().includes(q) || (svc.sku || "").toLowerCase().includes(q);
                  })
                  .map((svc) => {
                    const selected = selectedServices.find((s) => s.id === svc.id);
                    return (
                      <PressableScale
                        key={svc.id}
                        onPress={() => toggleSelectCatalogService(svc)}
                        style={{
                          backgroundColor: selected ? "rgba(16, 185, 129, 0.08)" : colors.surface,
                          borderWidth: 1.5,
                          borderColor: selected ? colors.primary : colors.border,
                          borderRadius: radius.md,
                          padding: layout.rowPadding,
                          marginBottom: layout.stack,
                          gap: space.md,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 120 }}>
                          <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: "700" }}>{svc.name}</Text>
                          <Text style={{ color: colors.focus, fontSize: 14, lineHeight: 20, fontWeight: "800", marginTop: space.xs, fontVariant: ["tabular-nums"] }}>
                            {formatMoney(Number(svc.unitPrice) || 0)}
                          </Text>
                        </View>

                        {selected ? (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap", justifyContent: "flex-end" }}>
                            {/* Qty +/- */}
                            <PressableScale
                              onPress={() => updateSelectedServiceQty(svc.id, -1)}
                              style={{
                                width: tapMin,
                                height: tapMin,
                                borderRadius: radius.md,
                                backgroundColor: colors.surfaceElevated,
                                borderWidth: 1,
                                borderColor: colors.border,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Minus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
                            </PressableScale>
                            <Text style={{ color: colors.text, fontWeight: "900", fontSize: 14, minWidth: 28, textAlign: "center", fontVariant: ["tabular-nums"] }}>
                              {selected.qty}
                            </Text>
                            <PressableScale
                              onPress={() => updateSelectedServiceQty(svc.id, 1)}
                              style={{
                                width: tapMin,
                                height: tapMin,
                                borderRadius: radius.md,
                                backgroundColor: colors.surfaceElevated,
                                borderWidth: 1,
                                borderColor: colors.border,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Plus size={icon.control} strokeWidth={icon.stroke} color={colors.text} />
                            </PressableScale>
                            <View
                              style={{
                                width: 28,
                                height: 28,
                                borderRadius: 14,
                                backgroundColor: colors.primary,
                                alignItems: "center",
                                justifyContent: "center",
                                marginLeft: 4,
                              }}
                            >
                              <Check size={icon.inline} strokeWidth={2.6} color="#FFFFFF" />
                            </View>
                          </View>
                        ) : (
                          <View
                            style={{
                              width: 28,
                              height: 28,
                              borderRadius: 14,
                              borderWidth: 2,
                              borderColor: colors.border,
                            }}
                          />
                        )}
                      </PressableScale>
                    );
                  })
              )}
            </ScrollView>
          )}

          {/* Bottom Confirmation Bar */}
          <View style={{ paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.divider, gap: space.sm }}>
            <Button
              title={
                selectedServices.length > 0
                  ? `Add ${selectedServices.length} Selected Service${selectedServices.length > 1 ? "s" : ""} · OK`
                  : "Cancel / Close"
              }
              size="lg"
              onPress={handleConfirmSelectedServices}
              style={{ backgroundColor: selectedServices.length > 0 ? colors.primary : colors.surfaceElevated }}
            />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const field = inputToken;
