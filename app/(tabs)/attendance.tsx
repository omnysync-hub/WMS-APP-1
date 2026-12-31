import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PickOne } from "@/components/projects/kit";
import { useMyProjects } from "@/components/projects/ProjectsHome";
import { isWorking } from "@/lib/projectText";
import { Alert, Linking, RefreshControl, ScrollView, Text, View } from "react-native";
import { SyncStatusBanner } from "@/components/ui/SyncStatusBanner";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { GeofenceMapCard } from "@/components/attendance/GeofenceMapCard";
import { PunchLogList } from "@/components/attendance/PunchLogList";
import { FaceCaptureCamera } from "@/components/face/FaceCaptureCamera";
import {
  fetchAttendance,
  fetchGeofenceZones,
  findNearestZone,
  getStableDeviceId,
  isCheckOutLog,
  submitAttendancePunch,
} from "@/services/attendanceService";
import { evaluateCheckInFace, warmFaceModels } from "@/services/face/pipeline";
import {
  APP_DOWNLOAD_URL,
  FACE_UNAVAILABLE_MESSAGE,
  ModelsMissingError,
  isFaceNativeAvailable,
  plainFaceError,
} from "@/services/face/onnxSessions";
import { applyShiftState, retryPendingTelemetryStop } from "@/services/telemetryService";
import {
  hydrateTelemetryStatus,
  useTelemetryStatusStore,
} from "@/services/telemetryStatus";
import { fixWireFields, getPinpointFix } from "@/services/pinpointLocation";
import {
  fetchEnrollmentStatus,
  hydrateEnrollmentEmbedding,
} from "@/services/face/enrollmentService";
import { FACE_THRESHOLDS, logFaceScores } from "@/services/face/thresholds";
import {
  ATTENDANCE_CORRECTION_ENABLED,
  requestPunchCorrection,
} from "@/services/attendanceCorrection";
import { useAuthStore } from "@/store/authStore";
import { deviceClockSkewMs, formatPktTime, pktDateKey, pktTodayKey, serverNow } from "@/lib/pktTime";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { colors, space, type, layout, icon, radius } from "@/constants/theme";
import type { AttendanceLog, GeofenceZone } from "@/types";
import type { DetectedFace } from "@/services/face/pipeline";

function AttendanceScreen() {
  const router = useRouter();
  const employee = useAuthStore((s) => s.employee);
  const setFaceHydrationError = useAuthStore((s) => s.setFaceHydrationError);
  const qc = useQueryClient();
  const { isOnline } = useNetworkStatus();
  const telemetryState = useTelemetryStatusStore((s) => s.state);

  // Audit fix 5(d): surface GPS tracking start/stop failure on the duty
  // screen (dashboard shows the same banner). Hydrate the persisted
  // stop-failed marker and retry an unconfirmed stop on mount.
  useEffect(() => {
    void hydrateTelemetryStatus()
      .then(() => retryPendingTelemetryStop())
      .catch(() => {});
  }, []);

  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  // Accuracy radius + mocked flag of the fix behind `coords` — sent to the
  // ERP with the punch so an imprecise or spoofed fix is visible, never
  // silently trusted.
  const [coordsMeta, setCoordsMeta] = useState<{
    accuracy: number | null;
    mocked: boolean;
  } | null>(null);
  // QA D3: the site card must not say "Finding your location…"
  // forever (no GPS fix / permission denied / emulator). After a
  // short wait it settles into a clear "not found yet" state that
  // points at GPS + the work-password path.
  const [locationUnavailable, setLocationUnavailable] = useState(false);
  const [locationWaitKey, setLocationWaitKey] = useState(0);
  const [showCamera, setShowCamera] = useState(false);
  const [targetPunchType, setTargetPunchType] = useState<"CHECK_IN" | "CHECK_OUT">("CHECK_IN");
  const [sessionZones, setSessionZones] = useState<GeofenceZone[] | null>(null);
  const [showBackupVerification, setShowBackupVerification] = useState(false);
  const [backupPassword, setBackupPassword] = useState("");
  const [processingFace, setProcessingFace] = useState(false);
  // Preflight: an install without the face native module must say so
  // before the camera opens — never after the photo is taken.
  const [faceUnavailable, setFaceUnavailable] = useState(
    () => !isFaceNativeAvailable()
  );
  const [showHistory, setShowHistory] = useState(false);
  // Punch correction (B3): a flagged REQUEST against an existing punch —
  // the original punch is never edited from here.
  const [showCorrection, setShowCorrection] = useState(false);
  const [correctionLogId, setCorrectionLogId] = useState<string | null>(null);
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctionBusy, setCorrectionBusy] = useState(false);
  const [lastResultBanner, setLastResultBanner] = useState<{
    kind: "ok" | "flagged" | "pending" | "error";
    title: string;
    detail?: string;
  } | null>(null);

  const captureTimestampRef = useRef<string | null>(null);
  // Failed-attempt session: attempts persist across camera close/reopen
  // and Cancel within the same PKT day + punch type (resetting on every
  // reopen meant the counter never reached the password-backup cap).
  // Reset on a recorded punch, a punch-type change, or a new PKT day.
  const attemptsKeyRef = useRef<{ day: string; punchType: string } | null>(null);
  const matchAttemptsRef = useRef(0);
  // Explicit "Try face again" from the backup card: one camera round even
  // though the cap is reached (a further failure reopens backup).
  const forceFaceOnceRef = useRef(false);

  const resetMatchAttempts = useCallback(() => {
    matchAttemptsRef.current = 0;
    attemptsKeyRef.current = null;
  }, []);

  /** Current failed-attempt count for this day/punch, resetting if stale. */
  const currentMatchAttempts = useCallback(
    (pType: "CHECK_IN" | "CHECK_OUT") => {
      const day = pktTodayKey();
      const key = attemptsKeyRef.current;
      if (!key || key.day !== day || key.punchType !== pType) {
        matchAttemptsRef.current = 0;
        attemptsKeyRef.current = { day, punchType: pType };
        return 0;
      }
      return matchAttemptsRef.current;
    },
    []
  );
  const scoresRef = useRef<{ faceMatchScore: number; livenessScore: number; notes?: string }>({
    faceMatchScore: 0,
    livenessScore: 0,
  });
  const enrolledRef = useRef<number[] | null>(null);

  const refreshLocation = useCallback(async () => {
    // Hardening A8: fired with `void` from mount/refresh handlers — a
    // permission or GPS rejection must not escape as unhandled.
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setLocationUnavailable(true);
        return;
      }
      // Pinpoint capture (was Balanced): the zone preview and any fallback
      // punch fix should be the best the phone can produce.
      const loc = await getPinpointFix({ timeoutMs: 3000 });
      if (!loc) return;
      setLocationUnavailable(false);
      setCoords({ lat: loc.coords.latitude, lng: loc.coords.longitude });
      setCoordsMeta(fixWireFields(loc));
    } catch {
      /* the zone card simply keeps its last state */
    }
  }, []);

  const loadZones = useCallback(
    async (force = false) => {
      if (!force && sessionZones !== null) return sessionZones;
      const zones = await fetchGeofenceZones(employee?.id);
      setSessionZones(zones);
      return zones;
    },
    [sessionZones, employee?.id]
  );

  // D3 timeout: no fix within 12s of waiting -> clear end state.
  // A later fix (or pull-to-refresh) clears it again.
  useEffect(() => {
    if (coords) {
      setLocationUnavailable(false);
      return;
    }
    const timer = setTimeout(() => setLocationUnavailable(true), 12000);
    return () => clearTimeout(timer);
  }, [coords, locationWaitKey]);

  useEffect(() => {
    void refreshLocation();
    setSessionZones(null);
    void loadZones(true).catch(() => {});
    // Warm the ONNX sessions NOW, while the user reads the screen — session
    // creation (two native InferenceSession.create calls) otherwise lands
    // inside the first punch's face evaluation, after the photo is taken.
    // ensureFaceSessions is single-flight + memoised, so this is a no-op
    // once warm. A models-missing failure is surfaced immediately as the
    // plain "install the latest app" banner — never swallowed into a
    // late failure after the photo is taken.
    void warmFaceModels().catch((e: unknown) => {
      // Any warm-up failure = face cannot run here; say so up front.
      console.warn("[face] warm-up failed:", e);
      setFaceUnavailable(true);
    });
    if (employee?.id) {
      void hydrateEnrollmentEmbedding(employee.id)
        .then((emb) => {
          enrolledRef.current = emb;
          if (emb) setFaceHydrationError(null);
        })
        .catch((e: unknown) => {
          // Record the failure — openCameraFlow retries against the server
          // enrolment record instead of assuming "not set up".
          setFaceHydrationError(
            plainFaceError(e, "Could not load your saved face data.")
          );
        });
    }
  }, [refreshLocation, employee?.id, setFaceHydrationError]);

  const history = useQuery({
    queryKey: ["attendance", employee?.id],
    enabled: !!employee?.id,
    queryFn: () => fetchAttendance(employee!.id),
  });

  const enrollmentStatus = useQuery({
    queryKey: ["enrollment", employee?.id],
    enabled: !!employee?.id,
    queryFn: () => fetchEnrollmentStatus(employee!.id),
  });

  // Calculate today's status — "today" is the Pakistan calendar day, the
  // same boundary the server files punches under.
  const todayLogs = useMemo(() => {
    if (!history.data?.length) return [];
    const todayKey = pktTodayKey();
    return history.data
      .filter((l) => pktDateKey(l.timestamp) === todayKey)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [history.data]);

  const latestTodayPunch = todayLogs[0] ?? null;
  // On-shift is classified from the LATEST punch overall, not today-only:
  // a 23:50 check-in is still an open shift after midnight, and the screen
  // must offer Check Out (and keep tracking) instead of flipping to
  // "Off Duty" at 00:00.
  const latestPunchOverall = useMemo(() => {
    if (!history.data?.length) return null;
    return [...history.data].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    )[0];
  }, [history.data]);
  // Hardening A6: one shared classification (attendanceService) — the
  // copy-pasted versions here called .toLowerCase() on unguarded fields.
  const isLatestCheckOut = Boolean(latestTodayPunch && isCheckOutLog(latestTodayPunch));

  const isCheckedIn = Boolean(
    latestPunchOverall && !isCheckOutLog(latestPunchOverall)
  );

  const firstTodayCheckIn = useMemo(() => {
    const checkIns = todayLogs.filter((l) => !isCheckOutLog(l));
    return checkIns[checkIns.length - 1] ?? null;
  }, [todayLogs]);

  const dutyHoursText = useMemo(() => {
    if (!firstTodayCheckIn) return null;
    const start = new Date(firstTodayCheckIn.timestamp).getTime();
    const end = isCheckedIn
      ? Date.now()
      : latestTodayPunch
        ? new Date(latestTodayPunch.timestamp).getTime()
        : Date.now();
    const diffMs = Math.max(0, end - start);
    const totalMinutes = Math.floor(diffMs / (1000 * 60));
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours === 0) return `${minutes}m`;
    return `${hours}h ${minutes}m`;
  }, [firstTodayCheckIn, isCheckedIn, latestTodayPunch]);

  const nearest = useMemo(() => {
    if (!coords || !sessionZones?.length) return null;
    return findNearestZone(coords.lat, coords.lng, sessionZones);
  }, [coords, sessionZones]);

  // Project site attendance (client flow: "team attendance on site"): the
  // ERP counts a punch for a project only when the punch names it.
  const projectsQuery = useMyProjects();
  const workingProjects = (projectsQuery.data ?? []).filter(isWorking);
  const [siteChoice, setSiteChoice] = useState<string | null>(null);
  const siteProjectId = workingProjects.some((p) => p.id === siteChoice) ? siteChoice : null;

  const mutation = useMutation({
    mutationFn: async (punchTypeToSubmit?: "CHECK_IN" | "CHECK_OUT") => {
      const pType = punchTypeToSubmit || targetPunchType;
      if (!employee?.id) throw new Error("Missing employee or GPS");
      // A punch is proof of presence AT PUNCH TIME: capture a fresh
      // pinpoint fix now instead of reusing the coordinates fetched when
      // this screen mounted (potentially minutes and metres stale). The
      // screen-mount fix is only a fallback when no fresh fix is obtainable.
      const fresh = await getPinpointFix().catch(() => null);
      const punchLat = fresh?.coords.latitude ?? coords?.lat;
      const punchLng = fresh?.coords.longitude ?? coords?.lng;
      if (punchLat == null || punchLng == null) {
        throw new Error("Missing employee or GPS");
      }
      const punchMeta = fresh ? fixWireFields(fresh) : coordsMeta;
      const zones = await loadZones();
      const near = findNearestZone(punchLat, punchLng, zones);
      const deviceId = await getStableDeviceId();
      // Hardening C15 + C8: file the punch at the instant the face photo
      // was CAPTURED (captureTimestampRef — previously written but never
      // read, so the timestamp was minted after the GPS wait), anchored
      // to the server clock so a wrong device clock can't mis-file it.
      const timestamp = captureTimestampRef.current ?? serverNow().toISOString();
      const { faceMatchScore, livenessScore, notes } = scoresRef.current;
      if (livenessScore == null || Number.isNaN(livenessScore)) {
        throw new Error("Face check incomplete — try again.");
      }

      return submitAttendancePunch({
        employeeId: employee.id,
        projectId: pType === "CHECK_IN" ? siteProjectId ?? undefined : undefined,
        geofenceZoneId: near?.zone.id,
        lat: punchLat,
        lng: punchLng,
        accuracy: punchMeta?.accuracy ?? null,
        mocked: punchMeta?.mocked ?? false,
        timestamp,
        faceMatchScore,
        livenessScore: Number(livenessScore),
        deviceId,
        punchType: pType,
        backupPassword: showBackupVerification ? backupPassword : undefined,
        notes:
          notes ??
          (near
            ? `Nearest: ${near.zone.name} (${Math.round(near.distanceM)}m)`
            : "No client geofence match"),
      });
    },
    onSuccess: (result) => {
      setShowCamera(false);
      captureTimestampRef.current = null;
      qc.invalidateQueries({ queryKey: ["attendance"] });

      const isCheckOutAction = targetPunchType === "CHECK_OUT";

      if (result.queued) {
        setShowBackupVerification(false);
        setBackupPassword("");
        setLastResultBanner({
          kind: "pending",
          title: "Saved on this phone",
          detail: "No network right now — please retry when you’re back online.",
        });
        return;
      }

      if (result.status === "rejected") {
        const staleHint =
          result.code === "STALE_PAYLOAD"
            ? " Tap Try again soon — the check timed out."
            : "";
        setLastResultBanner({
          kind: "error",
          title: isCheckOutAction ? "Check-out didn’t go through" : "Check-in didn’t go through",
          detail: `${result.message}${staleHint}`,
        });
        return;
      }

      resetMatchAttempts();
      // The punch was recorded (accepted or accepted-but-flagged): location
      // tracking follows the shift — clock-in starts it, clock-out stops it.
      if (employee?.id) {
        void applyShiftState(employee.id, !isCheckOutAction);
      }

      setShowBackupVerification(false);
      setBackupPassword("");

      const zone = result.zoneName ?? nearest?.zone.name ?? "site";

      if (result.status === "accepted-but-flagged") {
        setLastResultBanner({
          kind: "flagged",
          title: isCheckOutAction ? `Checked out from ${zone}` : `Checked in at ${zone}`,
          detail: `Office will review: ${result.flagReason ?? result.message}`,
        });
        return;
      }

      if (isCheckOutAction) {
        setLastResultBanner({
          kind: "ok",
          title: `Clocked out successfully`,
          detail: result.message || "Shift finished. Check-out recorded on ERP.",
        });
      } else {
        setLastResultBanner({
          kind: "ok",
          title: `You’re checked in at ${zone}`,
          detail: result.message || "Marked Available & Ready for jobs on ERP.",
        });
      }
    },
    onError: (e: Error) => {
      // Ambiguous failure (timeout after the server recorded the punch):
      // check whether it landed before inviting a retry — otherwise the
      // retry is rejected as a duplicate and location tracking stays in
      // the wrong state (never starts on check-in; keeps running
      // off-shift on check-out).
      const pType = targetPunchType;
      void (async () => {
        if (employee?.id) {
          try {
            const logs = await fetchAttendance(employee.id);
            qc.setQueryData(["attendance", employee.id], logs);
            const latest = [...logs].sort(
              (a, b) =>
                new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
            )[0];
            const landed =
              latest &&
              Date.now() - new Date(latest.timestamp).getTime() < 15 * 60 * 1000 &&
              (pType === "CHECK_OUT") === isCheckOutLog(latest);
            if (landed) {
              resetMatchAttempts();
              void applyShiftState(employee.id, pType === "CHECK_IN");
              setShowBackupVerification(false);
              setBackupPassword("");
              setLastResultBanner({
                kind: "ok",
                title:
                  pType === "CHECK_OUT"
                    ? "Clocked out successfully"
                    : "You're checked in",
                detail: "Your punch was recorded — the connection dropped while confirming it.",
              });
              return;
            }
          } catch {
            /* fall through to the plain error below */
          }
        }
        setLastResultBanner({
          kind: "error",
          title: pType === "CHECK_OUT" ? "Check-out failed" : "Check-in failed",
          detail: plainFaceError(e, "Please try again."),
        });
      })();
    },
  });

  const openFlowInFlightRef = useRef(false);

  async function openCameraFlow(pType: "CHECK_IN" | "CHECK_OUT" = "CHECK_IN") {
    // Double-tap guard: this flow awaits hydration/zone fetches; parallel
    // runs spawn duplicate alerts and camera opens.
    if (openFlowInFlightRef.current) return;
    openFlowInFlightRef.current = true;
    try {
      await openCameraFlowInner(pType);
    } finally {
      openFlowInFlightRef.current = false;
    }
  }

  async function openCameraFlowInner(pType: "CHECK_IN" | "CHECK_OUT" = "CHECK_IN") {
    setTargetPunchType(pType);
    setLastResultBanner(null);
    // Never punch against unknown state: if today's history failed to
    // load, the screen may be showing the wrong duty state.
    if (history.isError) {
      setLastResultBanner({
        kind: "error",
        title: "Couldn't load your attendance",
        detail: "Check your internet, pull down to refresh, then try again.",
      });
      void history.refetch();
      return;
    }
    // Preflight before anything else: no face module in this install
    // means no camera, no photo, no late failure — plain message +
    // download button (banner below) instead.
    if (!isFaceNativeAvailable()) {
      setFaceUnavailable(true);
      return;
    }
    // Second warm-up trigger: covers landing on this screen before the mount
    // effect's warm-up finished — blink + 550ms hold time hides the rest.
    void warmFaceModels().catch((e: unknown) => {
      console.warn("[face] warm-up failed:", e);
      setFaceUnavailable(true);
    });
    if (!coords) {
      // Try a fresh fix first, then distinguish permission-denied from
      // GPS-off/no-fix — each needs a different action, and neither may
      // dead-end: password punch stays reachable below.
      await refreshLocation();
      const perm = await Location.getForegroundPermissionsAsync().catch(
        () => null
      );
      if (perm && perm.status !== "granted") {
        Alert.alert(
          "Location permission needed",
          "Attendance needs your location. Allow location for this app in Settings, or use your work password below.",
          [
            { text: "Use work password", onPress: () => usePasswordInstead() },
            { text: "Open Settings", onPress: () => void Linking.openSettings() },
            { text: "Cancel", style: "cancel" },
          ]
        );
        return;
      }
      setLastResultBanner({
        kind: "error",
        title: "Location needed",
        detail: `Turn on GPS and wait a few seconds, then try ${pType === "CHECK_OUT" ? "Check out" : "Check in"} again — or use your work password below.`,
      });
      setShowBackupVerification(true);
      return;
    }

    if (!enrolledRef.current && employee?.id) {
      let emb: number[] | null = null;
      try {
        emb = await hydrateEnrollmentEmbedding(employee.id);
      } catch {
        emb = null;
      }
      enrolledRef.current = emb;

      if (!emb) {
        // Local copy missing/unloadable — ask the SERVER before concluding
        // anything. Face setup is one-time: an enrolled employee must never
        // be sent back to enrolment over a cache miss or a flaky fetch.
        let status: Awaited<ReturnType<typeof fetchEnrollmentStatus>> | null = null;
        try {
          status = await fetchEnrollmentStatus(employee.id);
        } catch {
          status = null;
        }

        if (status && !status.faceEnrolled) {
          Alert.alert(
            "Face not set up",
            "Take your enrollment photos once, then mark attendance with your face.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Set up face", onPress: () => router.push("/enrollment") },
            ]
          );
          return;
        }

        if (status?.faceEnrolled && status?.hasEmbedding) {
          // Server holds the face — retry the download with a short backoff.
          for (const delayMs of [800, 2000]) {
            await new Promise((r) => setTimeout(r, delayMs));
            try {
              emb = await hydrateEnrollmentEmbedding(employee.id);
            } catch {
              emb = null;
            }
            if (emb) break;
          }
          enrolledRef.current = emb;
          if (emb) setFaceHydrationError(null);
        }

        if (!emb) {
          setLastResultBanner({
            kind: "error",
            title: "Couldn't load your saved face",
            detail: status
              ? "Your face is set up, but this phone couldn't load it. Check your connection and try again."
              : "Couldn't check your face setup. Check your connection and try again.",
          });
          return;
        }
      }
    }

    let zones = sessionZones;
    try {
      zones = await loadZones();
    } catch {
      zones = sessionZones;
    }

    const near =
      coords && zones?.length ? findNearestZone(coords.lat, coords.lng, zones) : null;

    const proceed = () => {
      // Attempts are NOT reset here — they persist across reopen/Cancel
      // for this day + punch type (see attemptsKeyRef). Once the cap is
      // reached, go straight to password backup instead of another
      // camera round that can only fail the same way.
      const forceFace = forceFaceOnceRef.current;
      forceFaceOnceRef.current = false;
      if (!forceFace && currentMatchAttempts(pType) >= FACE_THRESHOLDS.maxMatchRetries) {
        setShowCamera(false);
        setShowBackupVerification(true);
        setLastResultBanner({
          kind: "error",
          title: "Face didn't match",
          detail: "Use your work password for backup verification. You must be online.",
        });
        return;
      }
      setShowBackupVerification(false);
      setShowCamera(true);
    };

    if (
      near &&
      !near.within &&
      near.distanceM > near.zone.radiusMeters * FACE_THRESHOLDS.farWarningMultiplier
    ) {
      Alert.alert(
        "Far from site",
        `You look about ${Math.round(near.distanceM)}m from ${near.zone.name}. Punch may be flagged.`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Continue anyway", onPress: proceed },
        ]
      );
      return;
    }

    if (near && !near.within) {
      Alert.alert(
        "Away from site",
        `Outside ${near.zone.name} (${Math.round(near.distanceM)}m). You can still continue — office may review.`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Continue", onPress: proceed },
        ]
      );
      return;
    }

    proceed();
  }

  async function onFaceCaptured(
    uri: string,
    face: DetectedFace,
    challenge: string | null
  ) {
    if (!enrolledRef.current) return;
    setProcessingFace(true);
    // Hardening C15/C8: stamp the capture instant (server-anchored) NOW —
    // the punch payload files exactly this moment, not the later submit.
    captureTimestampRef.current = serverNow().toISOString();

    // Every evaluation failure closes the camera (it previously stayed
    // mounted with the shutter locked and Capture stuck on "Working…",
    // so "Try again" pointed at a dead camera) and counts toward the
    // attempt cap. At the cap, password backup opens instead of another
    // retry — no failure mode is a dead end.
    const registerFailure = (title: string, detail: string) => {
      const next = currentMatchAttempts(targetPunchType) + 1;
      matchAttemptsRef.current = next;
      setShowCamera(false);
      if (next >= FACE_THRESHOLDS.maxMatchRetries) {
        setShowBackupVerification(true);
        logFaceScores({ outcome: "password_fallback" });
        setLastResultBanner({
          kind: "error",
          title,
          detail: `${detail} Use your work password for backup verification below. You must be online.`,
        });
      } else {
        setLastResultBanner({
          kind: "error",
          title,
          detail: `${detail} (${next}/${FACE_THRESHOLDS.maxMatchRetries})`,
        });
      }
    };

    try {
      const result = await evaluateCheckInFace({
        photoUri: uri,
        face,
        enrolledEmbedding: enrolledRef.current,
        // The camera only captures after the blink challenge passes;
        // pass that fact through instead of hardcoding it.
        challengeOk: challenge === "blink",
      });

      if (!result.ok) {
        if (result.reason === "models") {
          // Face can't run on this install at all: plain banner +
          // download (above) AND password backup, so the technician
          // can still punch today instead of being stranded.
          setFaceUnavailable(true);
          setShowCamera(false);
          setShowBackupVerification(true);
          setLastResultBanner({
            kind: "error",
            title: "Face check unavailable",
            detail: `${FACE_UNAVAILABLE_MESSAGE} You can use your work password below for today.`,
          });
          return;
        }
        registerFailure(
          result.reason === "spoof"
            ? "Couldn't verify live face"
            : result.reason === "quality"
              ? "Photo unclear"
              : result.reason === "low_match"
                ? "Face didn't match"
                : "Face check failed",
          result.message
        );
        return;
      }

      scoresRef.current = {
        faceMatchScore: result.faceMatchScore,
        livenessScore: result.livenessScore,
        notes: `Face match ${result.faceMatchScore.toFixed(3)} · liveness ${result.livenessScore.toFixed(3)}`,
      };
      setShowCamera(false);
      mutation.mutate(targetPunchType);
    } finally {
      setProcessingFace(false);
    }
  }

  /** Password escape from any camera dead end (blink timeout, permission,
   * no camera, detector/camera error). */
  function usePasswordInstead() {
    setShowCamera(false);
    setShowBackupVerification(true);
    logFaceScores({ outcome: "password_fallback_escape" });
    setLastResultBanner({
      kind: "error",
      title: "Backup verification",
      detail: "Use your work password below. You must be online — the office may review this punch.",
    });
  }

  async function submitCorrectionRequest() {
    const original = todayLogs.find((l) => l.id === correctionLogId) ?? latestTodayPunch;
    if (!original) {
      setLastResultBanner({
        kind: "error",
        title: "No punch to correct",
        detail: "There is no punch today to request a correction for.",
      });
      return;
    }
    if (correctionReason.trim().length < 3) {
      setLastResultBanner({
        kind: "error",
        title: "Reason required",
        detail: "Write why this punch is wrong — the office reviews the reason with your request.",
      });
      return;
    }
    if (!ATTENDANCE_CORRECTION_ENABLED) {
      // Defensive only: the flag is true in production builds (the ERP
      // endpoint exists — see services/attendanceCorrection.ts).
      setLastResultBanner({
        kind: "error",
        title: "Correction requests not available yet",
        detail:
          "The office system cannot receive correction requests yet. Ask your manager to fix this punch in the software — your original punch stays as it is.",
      });
      return;
    }
    try {
      setCorrectionBusy(true);
      // GPS integrity applies to the correction exactly as to a punch:
      // a fresh pinpoint fix, with its true accuracy + mocked flag sent
      // for the ERP to flag — never a stale or silently-trusted position.
      const fresh = await getPinpointFix().catch(() => null);
      if (!fresh) throw new Error("Could not get your current location. Turn on GPS and try again.");
      const meta = fixWireFields(fresh);
      const isCheckOutPunch = isCheckOutLog(original);
      await requestPunchCorrection({
        employeeId: employee!.id,
        originalLogId: original.id,
        requestedPunchType: isCheckOutPunch ? "CHECK_OUT" : "CHECK_IN",
        reason: correctionReason.trim(),
        lat: fresh.coords.latitude,
        lng: fresh.coords.longitude,
        accuracy: meta.accuracy,
        mocked: meta.mocked,
        timestamp: serverNow().toISOString(),
        deviceId: await getStableDeviceId(),
      });
      setCorrectionReason("");
      setShowCorrection(false);
      setLastResultBanner({
        kind: "ok",
        title: "Correction requested",
        detail: "The office will review it. Your original punch has not been changed.",
      });
    } catch (e) {
      setLastResultBanner({
        kind: "error",
        title: "Correction request failed",
        detail: plainFaceError(e, "Try again."),
      });
    } finally {
      setCorrectionBusy(false);
    }
  }

  function submitBackupVerification() {
    if (!isOnline) {
      setLastResultBanner({
        kind: "error",
        title: "Internet needed",
        detail: "Backup verification cannot be saved offline. Connect to the internet and try again.",
      });
      return;
    }
    if (!backupPassword.trim()) {
      setLastResultBanner({
        kind: "error",
        title: "Password needed",
        detail: "Enter the same work password you use to sign in.",
      });
      return;
    }
    captureTimestampRef.current = serverNow().toISOString();
    scoresRef.current = {
      faceMatchScore: 0,
      livenessScore: 0,
      notes: "Backup verification used after face match attempts were exhausted",
    };
    logFaceScores({ outcome: "password_fallback_submit" });
    mutation.mutate(targetPunchType);
  }

  const bannerTone =
    lastResultBanner?.kind === "ok"
      ? "success"
      : lastResultBanner?.kind === "flagged"
        ? "warn"
        : lastResultBanner?.kind === "pending"
          ? "info"
          : "error";

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
      refreshControl={
        <RefreshControl
          refreshing={history.isRefetching || enrollmentStatus.isRefetching}
          onRefresh={() => {
            setLocationUnavailable(false);
            setLocationWaitKey((k) => k + 1);
            void refreshLocation();
            void history.refetch();
            void enrollmentStatus.refetch();
          }}
          tintColor={colors.focus}
          colors={[colors.focus]}
          progressBackgroundColor={colors.surfaceElevated}
        />
      }
    >
      <ScreenHeader
        title="Attendance & Duty"
        subtitle="Check in to start shift & get assigned jobs. Check out at day's end."
      />

      <SyncStatusBanner showOffline={false} />
      {!isOnline && (
        <InlineBanner
          title="You’re offline"
          detail="Check-in needs an internet connection — punches are verified with the server in real time."
          tone="warn"
        />
      )}

      {deviceClockSkewMs() > 120_000 && (
        <InlineBanner
          title="Phone clock looks wrong"
          detail="This phone's date/time differs from the office system. Your punch is still filed at the correct server time, but turn on automatic date & time in phone Settings so times display right."
          tone="warn"
        />
      )}

      {lastResultBanner && (
        <InlineBanner
          title={lastResultBanner.title}
          detail={lastResultBanner.detail}
          tone={bannerTone}
        />
      )}

      {telemetryState === "stop-failed" && (
        <InlineBanner
          title="Location tracking may still be on"
          detail="You are off shift, but this phone couldn't confirm that location tracking stopped. If this message stays, please tell the office."
          tone="error"
        />
      )}

      {telemetryState === "start-failed" && (
        <InlineBanner
          title="Location tracking couldn't start"
          detail="If you are on shift, your location isn't being recorded — please tell the office."
          tone="error"
        />
      )}

      {history.isError && (
        <InlineBanner
          title="Couldn't load your attendance"
          detail="Your duty status below may be out of date. Check your internet and pull down to refresh before punching."
          tone="error"
        />
      )}

      {faceUnavailable && (
        <>
          <InlineBanner
            title="Face check unavailable"
            detail={FACE_UNAVAILABLE_MESSAGE}
            tone="error"
          />
          <Button
            title="Download the latest app"
            onPress={() =>
              void Linking.openURL(APP_DOWNLOAD_URL).catch(() =>
                Alert.alert(
                  "Couldn't open the download",
                  "Please ask the office for the latest app link."
                )
              )
            }
            style={{ marginBottom: space.sm }}
          />
          {!showBackupVerification && !(isLatestCheckOut && !isCheckedIn) && (
            <Button
              title="Use work password instead"
              variant="secondary"
              onPress={() => {
                setTargetPunchType(isCheckedIn ? "CHECK_OUT" : "CHECK_IN");
                usePasswordInstead();
              }}
              style={{ marginBottom: space.lg }}
            />
          )}
        </>
      )}

      {lastResultBanner?.kind === "error" && !showCamera && !showBackupVerification && (
        <Button
          title={`Try ${targetPunchType === "CHECK_OUT" ? "Check out" : "Check in"} again`}
          onPress={() => void openCameraFlow(targetPunchType)}
          style={{ marginBottom: space.lg }}
        />
      )}

      {!isCheckedIn && !latestTodayPunch && workingProjects.length ? (
        <View style={{ marginBottom: space.lg }}>
          <Text style={{ color: colors.text, marginBottom: space.sm, ...type.label }}>Working at a project today? Choose it before check-in.</Text>
          <PickOne
            items={workingProjects.map((p) => ({ id: p.id, title: p.name, detail: p.customer?.name ?? undefined }))}
            value={siteProjectId}
            onChange={setSiteChoice}
            searchLabel="Search project"
          />
        </View>
      ) : null}

      {/* Duty Status Hero Card */}
      <Card
        style={{
          marginBottom: layout.stack,
          borderWidth: 1.5,
          borderColor: isCheckedIn ? "rgba(34, 197, 94, 0.4)" : "rgba(100, 116, 139, 0.3)",
          backgroundColor: isCheckedIn ? "rgba(34, 197, 94, 0.05)" : colors.surface,
        }}
      >
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, marginBottom: space.xs }}>
              <View
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 5,
                  backgroundColor: isCheckedIn ? "#22C55E" : latestTodayPunch ? "#F59E0B" : "#94A3B8",
                }}
              />
              <Text
                style={{
                  fontSize: 16,
                  lineHeight: 22,
                  flex: 1,
                  fontWeight: "800",
                  color: isCheckedIn ? "#22C55E" : latestTodayPunch ? "#F59E0B" : colors.text,
                }}
              >
                {isCheckedIn
                  ? "Available & Ready (Checked In)"
                  : latestTodayPunch
                    ? "Checked Out"
                    : "Off Duty (Not Checked In)"}
              </Text>
            </View>

            <Text style={{ color: colors.textMuted, fontSize: 14, marginTop: 2 }}>
              {isCheckedIn
                ? `Available for dispatcher job assignment on ERP.`
                : latestTodayPunch
                  ? `Shift ended — your attendance for today is complete.`
                  : `Check in with your face to mark presence and become available.`}
            </Text>
          </View>
        </View>

        {/* Punch Time & Duty Stats */}
        {latestTodayPunch && (
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: space.md,
              backgroundColor: colors.surfaceElevated,
              padding: space.md,
              borderRadius: radius.md,
              marginTop: space.md,
            }}
          >
            <View>
              <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 17, fontWeight: "600", textTransform: "uppercase" }}>
                Latest Punch
              </Text>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700", marginTop: 2 }}>
                {formatPktTime(latestTodayPunch.timestamp)}
              </Text>
            </View>

            {dutyHoursText && (
              <View style={{ alignItems: "flex-end" }}>
                <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 17, fontWeight: "600", textTransform: "uppercase" }}>
                  Hours on Duty
                </Text>
                <Text style={{ color: colors.primary, fontSize: 15, fontWeight: "700", marginTop: 2 }}>
                  {dutyHoursText}
                </Text>
              </View>
            )}
          </View>
        )}
      </Card>

      <GeofenceMapCard
        label={
          nearest?.zone.name ??
          (sessionZones?.length === 0
            ? "No assigned site"
            : sessionZones
              ? "Location not checked yet"
              : "Loading sites…")
        }
        distanceM={nearest?.distanceM ?? null}
        radiusM={nearest?.zone.radiusMeters}
        state={
          sessionZones?.length === 0
            ? "no-zones"
            : locationUnavailable && !coords
              ? "unavailable"
              : "finding"
        }
      />

      {showCamera ? (
        <View style={{ marginTop: space.lg }}>
          <FaceCaptureCamera
            mode="checkin"
            enableBlinkChallenge
            busy={processingFace || mutation.isPending}
            captureLabel={targetPunchType === "CHECK_OUT" ? "Verify & Check Out" : "Verify & Check In"}
            onCancel={() => setShowCamera(false)}
            onUsePassword={usePasswordInstead}
            onCaptured={({ uri, face, challenge }) =>
              void onFaceCaptured(uri, face, challenge)
            }
          />
        </View>
      ) : showBackupVerification ? (
        <Card style={{ marginTop: space.lg }}>
          <Text style={{ color: colors.text, marginBottom: space.sm, ...type.body, fontWeight: "800" }}>
            Backup verification ({targetPunchType === "CHECK_OUT" ? "Check Out" : "Check In"})
          </Text>
          <Text style={{ color: colors.textMuted, marginBottom: space.md, ...type.subtitle }}>
            Enter your work password. The office may review this punch.
          </Text>
          <TextField
            value={backupPassword}
            onChangeText={setBackupPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Work password"
            placeholderTextColor={colors.placeholder}
            accessibilityLabel="Work password for backup verification"
            style={{ marginBottom: space.md, fontSize: 17 }}
          />
          <Button
            title={targetPunchType === "CHECK_OUT" ? "Verify & Check Out" : "Verify & Check In"}
            loading={mutation.isPending}
            disabled={!isOnline}
            onPress={submitBackupVerification}
          />
          <Button
            title="Try face again"
            variant="secondary"
            disabled={mutation.isPending}
            onPress={() => {
              setShowBackupVerification(false);
              setBackupPassword("");
              setLastResultBanner(null);
              forceFaceOnceRef.current = true;
              void openCameraFlow(targetPunchType);
            }}
            style={{ marginTop: space.sm }}
          />
          <Button
            title="Cancel"
            variant="ghost"
            size="md"
            disabled={mutation.isPending}
            onPress={() => {
              setShowBackupVerification(false);
              setBackupPassword("");
              setLastResultBanner(null);
            }}
            style={{ marginTop: space.sm }}
          />
        </Card>
      ) : (
        <View style={{ marginTop: space.lg, gap: space.md }}>
          {isCheckedIn ? (
            /* Checked In State: the only punch left today is Check Out.
               One check-in/check-out pair per day — no re-punch. */
            <Button
              testID="attendance-checkout"
              title="Check Out (Clock Out)"
              loading={mutation.isPending && targetPunchType === "CHECK_OUT"}
              onPress={() => void openCameraFlow("CHECK_OUT")}
              style={{
                minHeight: 60,
                backgroundColor: "#DC2626",
              }}
            />
          ) : isLatestCheckOut ? (
            /* Checked Out State: the day's pair is complete — no further
               punch action is offered (the ERP rejects re-punches too). */
            <Text
              style={{ color: colors.textMuted, textAlign: "center", ...type.subtitle }}
            >
              Attendance complete for today — no more punches needed.
            </Text>
          ) : (
            /* Off Duty State: Primary action is Check In */
            <Button
              testID="attendance-checkin"
              title="Check In (Clock In)"
              loading={mutation.isPending && targetPunchType === "CHECK_IN"}
              onPress={() => void openCameraFlow("CHECK_IN")}
              style={{ minHeight: 64 }}
            />
          )}

          {!enrollmentStatus.data?.faceEnrolled ? (
            <Button
              title="Set up face photos"
              variant="ghost"
              onPress={() => router.push("/enrollment")}
            />
          ) : (
            <>
              {/* Re-setup is ALWAYS offered once enrolled — never silently
                  hidden. The ERP only replaces the stored template when an
                  admin/HR has set allowFaceReenrollment for this employee
                  (POST /api/employees/[id]/enrollment action
                  "allow_reenrollment"); when it is off, say so here and the
                  enrollment screen shows the same locked explanation. */}
              <Button
                title="Re-setup face"
                variant="ghost"
                onPress={() => router.push("/enrollment")}
              />
              <Text style={{ color: colors.textDim, fontSize: 13, textAlign: "center" }}>
                {enrollmentStatus.data?.allowFaceReenrollment
                  ? "Re-setup is unlocked — new photos will replace your saved face."
                  : "Re-setup needs an admin to unlock face re-registration for you in the software first — tap Re-setup face to see the details."}
              </Text>
            </>
          )}
        </View>
      )}

      {/* Punch correction: request-only. The original punch is never
          overwritten — the office reviews the flagged request. */}
      {todayLogs.length > 0 ? (
        <View style={{ marginTop: layout.section }}>
          <Button
            title={showCorrection ? "Hide correction request" : "Wrong punch? Request a correction"}
            variant="ghost"
            size="md"
            onPress={() => {
              setCorrectionLogId((current) => current ?? latestTodayPunch?.id ?? null);
              setShowCorrection((v) => !v);
            }}
          />
          {showCorrection ? (
            <Card layoutAnimation style={{ marginTop: space.md }}>
              <Text style={{ color: colors.text, fontWeight: "800", marginBottom: space.sm }}>
                Which punch is wrong?
              </Text>
              {todayLogs.map((log) => {
                const selected = (correctionLogId ?? latestTodayPunch?.id) === log.id;
                const isOut = isCheckOutLog(log);
                return (
                  <PressableScale
                    key={log.id}
                    onPress={() => setCorrectionLogId(log.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={{
                      minHeight: 52,
                      justifyContent: "center",
                      padding: space.md,
                      borderRadius: radius.md,
                      borderWidth: 1,
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? colors.primaryMuted : colors.surfaceElevated,
                      marginBottom: space.sm,
                    }}
                  >
                    <Text style={{ color: colors.text, fontWeight: "700" }}>
                      {selected ? "✓ " : ""}{isOut ? "Check out" : "Check in"} · {formatPktTime(log.timestamp)}
                    </Text>
                  </PressableScale>
                );
              })}
              <Text style={{ color: colors.text, fontWeight: "800", marginTop: space.sm, marginBottom: space.sm }}>
                Why is it wrong? *
              </Text>
              <TextField
                value={correctionReason}
                onChangeText={setCorrectionReason}
                placeholder="e.g. I checked in at the site but the punch was recorded late"
                placeholderTextColor={colors.placeholder}
                multiline
                maxLength={300}
                accessibilityLabel="Reason for the correction request"
                style={{ minHeight: 88, marginBottom: space.md }}
              />
              <Text style={{ color: colors.textDim, fontSize: 13, marginBottom: space.md }}>
                This sends a request for the office to review — it does not change your original punch.
                {!ATTENDANCE_CORRECTION_ENABLED
                  ? " Correction requests are not switched on yet (the office system does not support them) — ask your manager to fix the punch in the software."
                  : ""}
              </Text>
              <Button
                title="Send correction request"
                loading={correctionBusy}
                onPress={() => void submitCorrectionRequest()}
              />
            </Card>
          ) : null}
        </View>
      ) : null}

      <Button
        title={showHistory ? "Hide today's logs" : "Show punch history"}
        variant="ghost"
        size="md"
        onPress={() => setShowHistory((v) => !v)}
        style={{ marginTop: layout.section }}
      />
      {showHistory ? (
        <>
          <Text
            style={{
              color: colors.text,
              fontWeight: "700",
              marginTop: space.md,
              marginBottom: space.sm,
            }}
          >
            Attendance Logs
          </Text>
          <PunchLogList logs={history.data ?? []} />
        </>
      ) : null}
    </ScrollView>
  );
}

export default withErrorBoundary(AttendanceScreen, "the attendance screen");
