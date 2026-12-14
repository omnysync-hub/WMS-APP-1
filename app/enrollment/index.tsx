import { useCallback, useEffect, useState } from "react";
import { Linking, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { FaceCaptureCamera } from "@/components/face/FaceCaptureCamera";
import {
  buildEnrollmentEmbedding,
  FaceQualityError,
  warmFaceModels,
} from "@/services/face/pipeline";
import {
  APP_DOWNLOAD_URL,
  FACE_UNAVAILABLE_MESSAGE,
  ModelsMissingError,
  isFaceNativeAvailable,
  plainFaceError,
} from "@/services/face/onnxSessions";
import {
  enrollFaceEmbedding,
  fetchEnrollmentStatus,
} from "@/services/face/enrollmentService";
import { FACE_THRESHOLDS } from "@/services/face/thresholds";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";
import { colors, space, type, layout, radius } from "@/constants/theme";
import type { DetectedFace } from "@/services/face/pipeline";

type Shot = { uri: string; face: DetectedFace };

export default function EnrollmentScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const employee = useAuthStore((s) => s.employee);
  const [shots, setShots] = useState<Shot[]>([]);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("Building your face code…");
  const [saveError, setSaveError] = useState<string | null>(null);
  // Failure kind decides the recovery: "save"/"build" are transient —
  // shots and the built embedding are KEPT and retry needs no re-shoot;
  // "quality" (brightness/inconsistency/spoof) needs new photos.
  const [failureKind, setFailureKind] = useState<"save" | "build" | "quality" | null>(null);
  const [pendingEmbedding, setPendingEmbedding] = useState<number[] | null>(null);
  const [justEnrolled, setJustEnrolled] = useState(false);
  // Preflight: an install without the face native module must say so
  // up front — never after the technician takes all 12 photos.
  const [faceUnavailable, setFaceUnavailable] = useState(
    () => !isFaceNativeAvailable()
  );

  const status = useQuery({
    queryKey: ["enrollment", employee?.id],
    enabled: !!employee?.id,
    queryFn: () => fetchEnrollmentStatus(employee!.id),
  });

  useEffect(() => {
    void warmFaceModels().catch((e: unknown) => {
      console.warn("[face] warm-up failed:", e);
      setFaceUnavailable(true);
    });
  }, []);

  const submit = useMutation({
    mutationFn: async (embedding: number[]) =>
      enrollFaceEmbedding({
        employeeId: employee!.id,
        embedding,
        actorName: employee?.name ?? undefined,
        actorRole: employee?.role,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["enrollment"] });
      setJustEnrolled(true);
      setSaveError(null);
      setFailureKind(null);
      setPendingEmbedding(null);
      toast("You’re enrolled", "success");
    },
    // No onError toast here: the caller reports each failure exactly
    // once (banner below) — this handler plus the finish() catch used
    // to double-toast every save failure.
  });

  /** Save an already-built embedding. Failure keeps shots + embedding. */
  const saveEmbedding = useCallback(
    async (embedding: number[]) => {
      setBusy(true);
      setActive(false);
      setSaveError(null);
      setFailureKind(null);
      setBusyLabel("Saving your face code…");
      try {
        await submit.mutateAsync(embedding);
      } catch (e: unknown) {
        if (e instanceof ModelsMissingError) setFaceUnavailable(true);
        // Refresh lock/status: the save may have landed server-side or
        // the account may now be locked — the banner below must match
        // reality, not invite a re-shoot into the re-registration lock.
        qc.invalidateQueries({ queryKey: ["enrollment"] });
        setSaveError(
          plainFaceError(
            e,
            "Could not save your face setup. Check your connection and tap Retry saving — your photos are kept."
          )
        );
        setFailureKind("save");
        setActive(false);
      } finally {
        setBusy(false);
        setBusyLabel("Building your face code…");
      }
    },
    [submit, qc]
  );

  const finish = useCallback(
    async (all: Shot[]) => {
      // Retry after a transient build failure reuses the same shots;
      // after a save failure the embedding already exists — save only.
      if (pendingEmbedding) {
        await saveEmbedding(pendingEmbedding);
        return;
      }
      setBusy(true);
      setActive(false);
      setSaveError(null);
      setFailureKind(null);
      setBusyLabel("Loading face models…");
      let embedding: number[];
      try {
        await warmFaceModels();
        setBusyLabel("Building your face code…");
        embedding = await buildEnrollmentEmbedding(all, setBusyLabel);
      } catch (e: unknown) {
        if (e instanceof ModelsMissingError) setFaceUnavailable(true);
        setSaveError(plainFaceError(e, "Could not build face code. Try again."));
        // Quality/inconsistency/spoof: new photos are the fix.
        // Anything else (model load, decode hiccup): retry the build
        // from the SAME shots — never wipe 12 photos for a transient.
        setFailureKind(e instanceof FaceQualityError ? "quality" : "build");
        setActive(false);
        setBusy(false);
        setBusyLabel("Building your face code…");
        return;
      }
      setPendingEmbedding(embedding);
      setBusy(false);
      await saveEmbedding(embedding);
    },
    [pendingEmbedding, saveEmbedding]
  );

  const retakePhotos = useCallback(() => {
    setShots([]);
    setPendingEmbedding(null);
    setSaveError(null);
    setFailureKind(null);
    setJustEnrolled(false);
    setActive(true);
  }, []);

  const onShot = useCallback(
    (uri: string, face: DetectedFace) => {
      setShots((prev) => {
        if (prev.length >= FACE_THRESHOLDS.enrollmentShots) return prev;
        const next = [...prev, { uri, face }];
        if (
          next.length === FACE_THRESHOLDS.enrollmentShots ||
          next.length % 3 === 0
        ) {
          toast(`Photo ${next.length} of ${FACE_THRESHOLDS.enrollmentShots}`, "success");
        }
        if (next.length >= FACE_THRESHOLDS.enrollmentShots) {
          queueMicrotask(() => void finish(next));
        }
        return next;
      });
    },
    [finish]
  );

  const showCamera =
    active && !busy && shots.length < FACE_THRESHOLDS.enrollmentShots;
  const photoLabel = `Photo ${Math.min(shots.length + 1, FACE_THRESHOLDS.enrollmentShots)} of ${FACE_THRESHOLDS.enrollmentShots}`;

  const isLocked = Boolean(status.data?.faceEnrolled && !status.data?.allowFaceReenrollment && !justEnrolled);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
      scrollEnabled={!showCamera}
    >
      <ScreenHeader
        title="Face setup"
        subtitle="A few photos now — then you check in with a blink."
      />

      {justEnrolled ? (
        <InlineBanner
          title="You’re enrolled"
          detail="You can check in with your face. Photos stayed on this phone."
          tone="success"
        />
      ) : isLocked ? (
        <InlineBanner
          title="Face Already Registered"
          detail="Your face is already enrolled. Re-registration is locked. To scan new face photos, an administrator must unlock face re-registration for your account in the software."
          tone="warn"
        />
      ) : status.isError ? (
        <InlineBanner
          title="Couldn't check your face setup"
          detail="Check your internet and reopen this screen — starting photos now could waste the effort if your face is already registered."
          tone="error"
        />
      ) : status.data?.faceEnrolled && status.data?.allowFaceReenrollment ? (
        <InlineBanner
          title="Re-Registration Unlocked"
          detail="Administrator authorization granted. Tap below to take new photos and update your face template."
          tone="success"
        />
      ) : (
        <InlineBanner
          title="Not enrolled yet"
          detail={`We’ll take ${FACE_THRESHOLDS.enrollmentShots} quick shots from different angles.`}
          tone="info"
        />
      )}

      {faceUnavailable && !justEnrolled && (
        <>
          <InlineBanner
            title="Face setup unavailable"
            detail={FACE_UNAVAILABLE_MESSAGE}
            tone="error"
          />
          <Button
            title="Download the latest app"
            onPress={() => void Linking.openURL(APP_DOWNLOAD_URL)}
            style={{ marginBottom: space.lg }}
          />
        </>
      )}

      {!!saveError && !faceUnavailable && (
        <InlineBanner
          title={
            failureKind === "quality"
              ? "Photos need a retake"
              : failureKind === "save"
                ? "Couldn’t save — photos kept"
                : "Something went wrong — photos kept"
          }
          detail={saveError}
          tone="error"
        />
      )}

      {!justEnrolled && !isLocked && (
        <Card style={{ marginBottom: layout.stack }}>
          <Text style={{ color: colors.text, fontWeight: "800", fontSize: 16, lineHeight: 22 }}>
            {busy ? busyLabel : showCamera ? photoLabel : "Ready when you are"}
          </Text>
          <Text style={{ color: colors.textMuted, marginTop: space.xs, ...type.subtitle }}>
            {busy
              ? "Hang tight — this only takes a moment."
              : showCamera
                ? "Follow the pose line on the camera."
                : `Progress: ${shots.length} / ${FACE_THRESHOLDS.enrollmentShots}`}
          </Text>
          <View style={styles.dots}>
            {Array.from({ length: FACE_THRESHOLDS.enrollmentShots }).map((_, i) => (
              <View
                key={i}
                style={[styles.dot, i < shots.length ? styles.dotOn : styles.dotOff]}
              />
            ))}
          </View>
        </Card>
      )}

      {justEnrolled ? (
        <View style={{ gap: space.md }}>
          <Button title="Go to check-in" onPress={() => router.replace("/(tabs)/attendance")} />
          <Button title="Done" variant="secondary" onPress={() => router.back()} />
        </View>
      ) : isLocked ? (
        <View style={{ gap: space.md }}>
          <Button title="Go to check-in" onPress={() => router.replace("/(tabs)/attendance")} />
          <Button title="Back" variant="secondary" onPress={() => router.back()} />
        </View>
      ) : showCamera ? (
        <FaceCaptureCamera
          mode="enroll"
          enableBlinkChallenge={false}
          shotIndex={shots.length}
          shotTotal={FACE_THRESHOLDS.enrollmentShots}
          busy={busy}
          onCancel={() => setActive(false)}
          onCaptured={({ uri, face }) => onShot(uri, face)}
        />
      ) : failureKind && shots.length > 0 && !busy ? (
        <View style={{ gap: space.md }}>
          {failureKind === "quality" ? (
            <Button title="Retake photos" onPress={retakePhotos} />
          ) : (
            <>
              <Button
                title={
                  failureKind === "save"
                    ? "Retry saving — no new photos needed"
                    : "Try again with the same photos"
                }
                loading={submit.isPending}
                disabled={submit.isPending || faceUnavailable}
                onPress={() => void finish(shots)}
              />
              <Button title="Retake photos instead" variant="secondary" onPress={retakePhotos} />
            </>
          )}
          <Button title="Cancel" variant="ghost" size="md" onPress={() => router.back()} />
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          <Button
            title={busy ? busyLabel : status.data?.faceEnrolled ? "Re-register face photos" : "Start photos"}
            loading={busy || submit.isPending}
            disabled={busy || submit.isPending || faceUnavailable || status.isError || status.isLoading}
            onPress={() => {
              setShots([]);
              setPendingEmbedding(null);
              setSaveError(null);
              setFailureKind(null);
              setJustEnrolled(false);
              setActive(true);
            }}
          />
          {shots.length > 0 && !busy && (
            <Button title="Start over" variant="secondary" onPress={() => setShots([])} />
          )}
          <Button title="Cancel" variant="ghost" size="md" onPress={() => router.back()} />
        </View>
      )}
    </ScrollView>
  );
}

const styles = {
  dots: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    gap: 8,
    marginTop: space.md,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  dotOn: { backgroundColor: colors.focus },
  dotOff: { backgroundColor: colors.surfaceElevated },
};
