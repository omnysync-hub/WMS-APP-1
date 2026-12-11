/**
 * Production face capture — one stable camera session, countdown shutter, no remount jank.
 *
 * Enroll: face in frame → short hold → auto shutter (ONNX liveness later).
 * Check-in: optional blink, then same hold → shutter.
 *
 * Critical: VisionCamera requires memoized `outputs`. Recreating them on each
 * status re-render tears down ImageCapture → "Camera is closed".
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import {
  Camera,
  CommonResolutions,
  useCameraDevice,
  useCameraPermission,
  usePhotoOutput,
} from "react-native-vision-camera";
import { createFaceDetectorOutput, type Face } from "react-native-vision-camera-face-detector";
import { Button } from "@/components/ui/Button";
import { colors, layout, radius, space, type } from "@/constants/theme";
import type { DetectedFace } from "@/services/face/pipeline";
import {
  verifyChallenge,
  type ChallengeKind,
  type LandmarkSample,
} from "@/services/face/challenge";
import { logFaceScores } from "@/services/face/thresholds";
import { haptic } from "@/lib/haptics";

export type FaceCaptureResult = {
  uri: string;
  face: DetectedFace;
  challenge: ChallengeKind;
};

type Props = {
  mode: "enroll" | "checkin";
  onCaptured: (result: FaceCaptureResult) => void;
  onCancel?: () => void;
  busy?: boolean;
  /** 0-based shot index (enrollment multi-shot). Changing this re-arms the shutter. */
  shotIndex?: number;
  shotTotal?: number;
  /** Blink once before hold (check-in). Off for enroll — smooth + ONNX covers spoof. */
  enableBlinkChallenge?: boolean;
  captureLabel?: string;
  /**
   * Escape hatch (check-in only): abandon face capture for work-password
   * backup verification. Shown when the blink challenge times out and on
   * camera/permission/detector dead ends, so no state traps the user.
   */
  onUsePassword?: () => void;
};

const HOLD_MS = 550;
/**
 * Blink challenge cap: ML Kit eye classification never fires on some
 * cheap phones / in some light, and an uncapped challenge is an infinite
 * dead end. After this long without a detected blink, offer the
 * password escape (check-in) or a fresh re-arm.
 */
const BLINK_TIMEOUT_MS = 20_000;
/** Consecutive detector errors (no successful detection between) before
 * the detector-error overlay with Cancel/retry replaces the preview. */
const DETECTOR_ERROR_LIMIT = 3;
/** Pause after each shot so the user sees feedback before the next auto-shutter. */
const BETWEEN_SHOT_MS = 700;
const CAPTURE_SETTINGS = { flashMode: "off" as const, enableShutterSound: false };
// Quality is set on usePhotoOutput — keep modest for faster JPEG decode.

/** Cycle through angles — index wraps so 12+ shots still get variety. */
const ENROLL_POSES = [
  "Look straight at the camera",
  "Turn a little left",
  "Turn a little right",
  "Look straight — chin slightly up",
  "Look straight — chin slightly down",
  "Turn left again — hold still",
  "Turn right again — hold still",
  "Look straight — closer to the oval",
  "Slight left — eyes open",
  "Slight right — eyes open",
  "Look straight — relax",
  "Last angles — look straight",
];

function poseHint(index: number, total: number): string {
  if (total <= 1) return "Center your face — hold still";
  return ENROLL_POSES[index % ENROLL_POSES.length] ?? "Hold still";
}

function mapFace(face: Face): DetectedFace {
  const bounds = face.bounds;
  const landmarks = face.landmarks;
  let eyes: DetectedFace["eyes"];
  if (landmarks?.LEFT_EYE && landmarks?.RIGHT_EYE) {
    eyes = {
      left: { x: landmarks.LEFT_EYE.x, y: landmarks.LEFT_EYE.y },
      right: { x: landmarks.RIGHT_EYE.x, y: landmarks.RIGHT_EYE.y },
    };
  }
  return {
    box: {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
    },
    eyes,
    landmarks: {
      leftEyeOpenProb: face.leftEyeOpenProbability,
      rightEyeOpenProb: face.rightEyeOpenProbability,
      yaw: face.yawAngle,
      pitch: face.pitchAngle,
    },
  };
}

function toFileUri(path: string): string {
  return path.startsWith("file://") ? path : `file://${path}`;
}

export function FaceCaptureCamera({
  mode,
  onCaptured,
  onCancel,
  busy = false,
  shotIndex = 0,
  shotTotal = 1,
  enableBlinkChallenge,
  captureLabel,
  onUsePassword,
}: Props) {
  const wantBlink = enableBlinkChallenge ?? mode === "checkin";
  const device = useCameraDevice("front");
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  const photoOutput = usePhotoOutput({
    // Cap the capture at ~0.8MP. With no target the sensor default is up to
    // 12MP, and the face pipeline then JPEG-decodes that full frame in pure
    // JS (jpeg-js) only to downscale it to a 960px working image for 80/112px
    // model crops — the single biggest cost in a punch (~1.5s decode + ~0.4s
    // EXIF rotate at 12MP vs ~0.15s total at this size in benchmarks).
    // HD_4_3's 1024px long edge still lands on the same 960px working image,
    // so model inputs, quality gates and match behaviour are unchanged.
    targetResolution: CommonResolutions.HD_4_3,
    containerFormat: "jpeg",
    qualityPrioritization: "speed",
    quality: 0.6,
  });

  const latestFace = useRef<DetectedFace | null>(null);
  const samplesRef = useRef<LandmarkSample[]>([]);
  const blinkOkRef = useRef(!wantBlink);
  const shutterLock = useRef(false);
  // Hardening A13: the post-capture hand-off timer — cleared on unmount
  // so a punch can never be submitted after the user cancelled.
  const captureTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const faceSinceRef = useRef<number | null>(null);
  const lastStatusRef = useRef("");
  const sessionReady = useRef(false);
  const onFacesRef = useRef<(faces: Face[]) => void>(() => {});
  const onCapturedRef = useRef(onCaptured);
  onCapturedRef.current = onCaptured;

  const [faceOk, setFaceOk] = useState(false);
  const [blinkOk, setBlinkOk] = useState(!wantBlink);
  const [status, setStatus] = useState(poseHint(shotIndex, shotTotal));
  const [phase, setPhase] = useState<"seek" | "blink" | "hold" | "done">("seek");
  const [capturing, setCapturing] = useState(false);
  const [blinkTimedOut, setBlinkTimedOut] = useState(false);
  const [blinkAttempt, setBlinkAttempt] = useState(0);
  const [detectorError, setDetectorError] = useState(false);
  const detectorErrorsRef = useRef(0);
  // Hardening A9: camera failures must be VISIBLE in production — the old
  // onError handlers only logged in __DEV__, so a busy/dead camera on a
  // cheap phone showed a frozen preview and a Capture button that never
  // enabled, with no explanation and no way out.
  const [cameraError, setCameraError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const faceOutput = useMemo(
    () =>
      createFaceDetectorOutput({
        performanceMode: "fast",
        runLandmarks: true,
        runClassifications: true,
        trackingEnabled: true,
        outputResolution: "preview",
        onFacesDetected: (faces) => onFacesRef.current(faces),
        onError: (err) => {
          if (__DEV__) console.warn("[face] detect", err);
          // Hardening A9: surface detector failures in all builds —
          // setStatusSafe dedupes, so a repeatedly failing detector
          // doesn't thrash state. Repeated failures with no successful
          // detection between them escalate to an overlay with
          // Try again / Cancel / password escape — never a silent hang.
          detectorErrorsRef.current += 1;
          if (detectorErrorsRef.current >= DETECTOR_ERROR_LIMIT) {
            setDetectorError(true);
          } else {
            setStatusSafe("Face detection hiccup — hold still");
          }
        },
      }),
    []
  );

  const outputs = useMemo(() => [faceOutput, photoOutput], [faceOutput, photoOutput]);

  useEffect(() => {
    void photoOutput.prepareSettings([CAPTURE_SETTINGS]).catch(() => {});
  }, [photoOutput]);

  const setStatusSafe = (s: string) => {
    if (lastStatusRef.current === s) return;
    lastStatusRef.current = s;
    setStatus(s);
  };

  const clearHold = () => {
    faceSinceRef.current = null;
  };

  const armSession = useCallback(() => {
    clearHold();
    shutterLock.current = false;
    setCapturing(false);
    samplesRef.current = [];
    latestFace.current = null;
    blinkOkRef.current = !wantBlink;
    setBlinkOk(!wantBlink);
    setFaceOk(false);
    setPhase(wantBlink ? "blink" : "seek");
    lastStatusRef.current = "";
    const hint = poseHint(shotIndex, shotTotal);
    setStatusSafe(
      wantBlink
        ? "Blink once, then hold still"
        : shotTotal > 1
          ? `Photo ${shotIndex + 1} of ${shotTotal}: ${hint}`
          : hint
    );
    setBlinkTimedOut(false);
    setDetectorError(false);
    detectorErrorsRef.current = 0;
  }, [wantBlink, shotIndex, shotTotal]);

  useEffect(() => {
    // Hardening A8: requestPermission can reject on OEM builds — never
    // leave it as an unhandled rejection. When permission is permanently
    // denied the OS dialog can no longer be shown — the fallback below
    // deep-links to Settings instead of re-requesting into the void.
    if (!hasPermission && canRequestPermission) {
      void requestPermission().catch(() => {});
    }
  }, [hasPermission, canRequestPermission, requestPermission]);

  // Blink cap: if no blink is detected within the window, surface the
  // escape instead of leaving the user blinking at a dead challenge.
  useEffect(() => {
    if (!wantBlink || blinkOk || busy) return;
    const t = setTimeout(() => {
      if (!blinkOkRef.current && !shutterLock.current) {
        setBlinkTimedOut(true);
        setStatusSafe("Blink not detected — try brighter light, or use your password");
        logFaceScores({ outcome: "challenge_timeout", challenge: "blink" });
      }
    }, BLINK_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [wantBlink, blinkOk, busy, retryNonce, shotIndex, blinkAttempt]);

  useEffect(() => {
    return () => {
      if (captureTimerRef.current) clearTimeout(captureTimerRef.current);
    };
  }, []);

  useEffect(() => {
    armSession();
  }, [shotIndex, armSession]);

  const takePhoto = useCallback(async () => {
    if (shutterLock.current || busy) return;
    if (!sessionReady.current) {
      setStatusSafe("Camera warming up…");
      return;
    }
    if (!latestFace.current) {
      setStatusSafe("No face — center yourself");
      return;
    }
    if (wantBlink && !blinkOkRef.current) {
      setStatusSafe("Blink once first");
      return;
    }

    shutterLock.current = true;
    clearHold();
    setCapturing(true);
    setStatusSafe("Capturing…");
    void haptic.press();

    try {
      const photo = await photoOutput.capturePhoto(CAPTURE_SETTINGS, {});
      let path: string;
      try {
        path = await photo.saveToTemporaryFileAsync();
      } finally {
        photo.dispose();
      }
      if (!path) throw new Error("save_failed");
      const uri = toFileUri(path);
      const face = latestFace.current;
      const isLast = shotIndex + 1 >= shotTotal;

      setCapturing(false);
      setPhase("done");
      setStatusSafe(
        isLast
          ? `All ${shotTotal} photos done — saving…`
          : `Photo ${shotIndex + 1} of ${shotTotal} ✓ — ${poseHint(shotIndex + 1, shotTotal)}`
      );
      void haptic.success();
      logFaceScores({
        outcome: "capture_ok",
        challenge: wantBlink ? "blink" : null,
      });

      // Stay locked until parent advances shotIndex (or unmounts on last shot).
      // Unlocking here caused endless re-capture with a stale onShot closure.
      captureTimerRef.current = setTimeout(() => {
        onCapturedRef.current({
          uri,
          face,
          challenge: wantBlink ? "blink" : null,
        });
      }, isLast ? 400 : BETWEEN_SHOT_MS);
    } catch (e: unknown) {
      shutterLock.current = false;
      setCapturing(false);
      setPhase(blinkOkRef.current ? "seek" : "blink");
      const msg = e instanceof Error ? e.message : String(e);
      setStatusSafe(
        /closed/i.test(msg)
          ? "Camera busy — hold still again"
          : /save_failed|path|file/i.test(msg)
            ? "Couldn't save — tap Capture"
            : "Capture failed — tap Capture"
      );
      void haptic.error();
      logFaceScores({
        outcome: "capture_fail",
        challenge: msg.slice(0, 120),
      });
    }
  }, [busy, photoOutput, shotIndex, shotTotal, wantBlink]);

  const onFacesDetected = useCallback(
    (faces: Face[]) => {
      detectorErrorsRef.current = 0;
      if (shutterLock.current || busy || phase === "done") return;

      if (faces.length !== 1) {
        clearHold();
        latestFace.current = null;
        setFaceOk(false);
        setStatusSafe(
          faces.length > 1
            ? "Only one person please"
            : wantBlink && !blinkOkRef.current
              ? "Center face, then blink"
              : poseHint(shotIndex, shotTotal)
        );
        return;
      }

      const f = faces[0];
      const detected = mapFace(f);
      latestFace.current = detected;
      setFaceOk(true);

      samplesRef.current.push({
        leftEyeOpenProb: f.leftEyeOpenProbability,
        rightEyeOpenProb: f.rightEyeOpenProbability,
        smilingProb: f.smilingProbability,
        yaw: f.yawAngle,
        at: Date.now(),
      });
      if (samplesRef.current.length > 36) samplesRef.current.shift();

      if (wantBlink && !blinkOkRef.current) {
        setPhase("blink");
        if (verifyChallenge("blink", samplesRef.current)) {
          blinkOkRef.current = true;
          setBlinkOk(true);
          samplesRef.current = [];
          void haptic.success();
          setStatusSafe("Blink OK — hold still");
          setPhase("hold");
          logFaceScores({ outcome: "challenge_pass", challenge: "blink" });
        } else {
          // Plain wording only — never the raw eye-open probability.
          setStatusSafe("Blink once clearly");
          return;
        }
      }

      if (!faceSinceRef.current) {
        faceSinceRef.current = Date.now();
        setPhase("hold");
        setStatusSafe("Hold still…");
      }

      const held = Date.now() - faceSinceRef.current;
      if (held >= HOLD_MS) {
        void takePhoto();
      } else {
        setStatusSafe("Hold still…");
      }
    },
    [busy, phase, takePhoto, wantBlink, shotIndex, shotTotal]
  );

  onFacesRef.current = onFacesDetected;

  if (!hasPermission) {
    return (
      <View style={styles.fallback}>
        <Text style={styles.text}>
          {canRequestPermission
            ? "Camera permission required"
            : "Camera permission is off for this app. Turn it on in Settings, then come back."}
        </Text>
        {canRequestPermission ? (
          <Button title="Allow camera" onPress={() => void requestPermission().catch(() => {})} />
        ) : (
          <Button title="Open Settings" onPress={() => void Linking.openSettings()} />
        )}
        {!!onUsePassword && (
          <Button
            title="Use work password instead"
            variant="secondary"
            onPress={onUsePassword}
            style={{ marginTop: space.sm }}
          />
        )}
        {!!onCancel && (
          <Button title="Cancel" variant="secondary" onPress={onCancel} style={{ marginTop: space.sm }} />
        )}
      </View>
    );
  }

  if (!device) {
    return (
      <View style={styles.fallback}>
        <Text style={styles.text}>
          No front camera found on this phone. If this keeps happening, restart the app.
        </Text>
        <Button
          title="Try again"
          onPress={() => {
            setRetryNonce((n) => n + 1);
            armSession();
          }}
        />
        {!!onUsePassword && (
          <Button
            title="Use work password instead"
            variant="secondary"
            onPress={onUsePassword}
            style={{ marginTop: space.sm }}
          />
        )}
        {!!onCancel && (
          <Button title="Cancel" variant="secondary" onPress={onCancel} style={{ marginTop: space.sm }} />
        )}
      </View>
    );
  }

  const label =
    captureLabel ??
    (shotTotal > 1 ? `Photo ${shotIndex + 1} of ${shotTotal}` : "Capture");

  const ringColor =
    phase === "done"
      ? colors.success
      : capturing
        ? colors.primary
        : faceOk && blinkOk
          ? colors.success
          : wantBlink && !blinkOk
            ? colors.high
            : colors.primary;

  return (
    <View style={styles.wrap}>
      <Camera
        key={retryNonce}
        style={StyleSheet.absoluteFill}
        device={device}
        isActive={true}
        outputs={outputs}
        onConfigured={() => {
          sessionReady.current = true;
        }}
        onStopped={() => {
          sessionReady.current = false;
        }}
        onError={(err) => {
          if (__DEV__) console.warn("[face] camera", err);
          // Hardening A9: a dead/busy camera (another app holding it,
          // OEM camera-service failure) must show a recovery path in
          // production, not a silently frozen preview.
          sessionReady.current = false;
          setCameraError(true);
          setStatusSafe("Camera problem — tap Try again");
        }}
      />
      {cameraError && (
        <View style={styles.errorOverlay}>
          <Text style={styles.hint}>Camera isn't responding</Text>
          <Text style={styles.meta}>
            Another app may be using it. Close other camera apps, then try again.
          </Text>
          <Button
            title="Try again"
            onPress={() => {
              setCameraError(false);
              sessionReady.current = false;
              setRetryNonce((n) => n + 1);
              armSession();
            }}
            style={{ marginTop: space.md }}
          />
          {!!onUsePassword && (
            <Button
              title="Use work password instead"
              variant="secondary"
              onPress={onUsePassword}
              style={{ marginTop: space.sm }}
            />
          )}
          {!!onCancel && (
            <Button title="Cancel" variant="secondary" onPress={onCancel} style={{ marginTop: space.sm }} />
          )}
        </View>
      )}
      {detectorError && !cameraError && (
        <View style={styles.errorOverlay}>
          <Text style={styles.hint}>Face detection isn't working</Text>
          <Text style={styles.meta}>
            The camera can't read faces right now. Try again in brighter light.
          </Text>
          <Button
            title="Try again"
            onPress={() => {
              setDetectorError(false);
              detectorErrorsRef.current = 0;
              sessionReady.current = false;
              setRetryNonce((n) => n + 1);
              armSession();
            }}
            style={{ marginTop: space.md }}
          />
          {!!onUsePassword && (
            <Button
              title="Use work password instead"
              variant="secondary"
              onPress={onUsePassword}
              style={{ marginTop: space.sm }}
            />
          )}
          {!!onCancel && (
            <Button title="Cancel" variant="secondary" onPress={onCancel} style={{ marginTop: space.sm }} />
          )}
        </View>
      )}
      <View style={styles.vignette} pointerEvents="none" />
      <View pointerEvents="none" style={[styles.oval, { borderColor: ringColor }]} />

      <View style={styles.overlay}>
        <Text style={styles.hint}>{status}</Text>
        <Text style={styles.meta}>
          {shotTotal > 1
            ? `Photo ${shotIndex + 1} of ${shotTotal}`
            : mode === "checkin"
              ? "Check-in"
              : "Enroll"}
          {blinkOk && wantBlink ? " · blink ✓" : ""}
        </Text>

        <Button
          testID="face-capture"
          title={capturing || busy || phase === "done" ? "Working…" : label}
          loading={capturing || busy || phase === "done"}
          disabled={busy || capturing || phase === "done" || !faceOk}
          onPress={() => void takePhoto()}
          style={{ marginTop: space.md }}
        />
        {blinkTimedOut && !blinkOk && (
          <>
            {!!onUsePassword && (
              <Button
                title="Use work password instead"
                variant="secondary"
                onPress={onUsePassword}
                style={{ marginTop: space.sm }}
              />
            )}
            <Button
              title="Try blink again"
              variant="secondary"
              onPress={() => {
                samplesRef.current = [];
                setBlinkTimedOut(false);
                setBlinkAttempt((n) => n + 1);
                setStatusSafe("Blink once, then hold still");
              }}
              style={{ marginTop: space.sm }}
            />
          </>
        )}
        {!!onCancel && (
          <Button testID="face-cancel" title="Cancel" variant="secondary" onPress={onCancel} style={{ marginTop: space.sm }} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    minHeight: 460,
    borderRadius: radius.xl,
    overflow: "hidden",
    backgroundColor: "#000",
  },
  vignette: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.2)",
  },
  oval: {
    position: "absolute",
    alignSelf: "center",
    top: "11%",
    width: "64%",
    height: "52%",
    borderRadius: 999,
    borderWidth: 3,
  },
  overlay: {
    position: "absolute",
    left: space.md,
    right: space.md,
    bottom: space.md,
  },
  errorOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.82)",
    alignItems: "center",
    justifyContent: "center",
    padding: layout.screen,
  },
  hint: {
    color: "#fff",
    fontWeight: "800",
    textAlign: "center",
    fontSize: 16,
    lineHeight: 22,
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowRadius: 4,
  },
  meta: {
    color: "rgba(255,255,255,0.75)",
    textAlign: "center",
    marginTop: space.xs,
    fontSize: 13,
    lineHeight: 18,
  },
  fallback: {
    minHeight: 220,
    justifyContent: "center",
    padding: layout.cardPadding,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
  },
  text: { color: colors.text, marginBottom: space.md, textAlign: "center", ...type.body },
});
