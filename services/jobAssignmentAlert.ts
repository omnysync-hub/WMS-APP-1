import { Platform, Vibration } from "react-native";
import * as Notifications from "expo-notifications";
import { setAudioModeAsync, createAudioPlayer, type AudioPlayer } from "expo-audio";
import {
  useIncomingJobStore,
  type IncomingJobAlert,
} from "@/store/incomingJobStore";
import { startNativeAlarm, stopNativeAlarm } from "@/services/nativeAlarm";

/** Android channel identifier for assigned job ringtones (v5: custom ringtone.mp3 + native alarm service + bypassDnd) */
export const JOB_RING_CHANNEL = "job-ring-v5";
export const URGENT_CHANNEL = "urgent-dispatch-v3";
export const GENERAL_CHANNEL = "general-dispatch";

export const JOB_RING_SOUND = "ringtone.mp3";
export const ALERT_SOUND = "alert_chime.wav";
export const RING_NOTIFICATION_ID = "job-incoming-assignment-ring";

const alarmAudio = {
  usage: Notifications.AndroidAudioUsage.ALARM,
  contentType: Notifications.AndroidAudioContentType.SONIFICATION,
  flags: {
    enforceAudibility: true,
    requestHardwareAudioVideoSynchronization: false,
  },
};

// Vibration rhythm: delay 0ms, buzz 1000ms, pause 400ms, buzz 1000ms, pause 400ms...
const VIBRATION_PATTERN = [0, 1000, 400, 1000, 400, 1000, 400, 1000];

let ringInterval: ReturnType<typeof setInterval> | null = null;
let currentRingingJob: IncomingJobAlert | null = null;
let activeAudioPlayer: AudioPlayer | null = null;

// Registries of accepted jobs/requests so accepted alerts never repeat.
// CONFIRMED = the ERP has the accept (transition responded, or a live fetch
// showed the job past Assigned). QUEUED = the technician tapped accept
// offline and the mutation sits in pending_mutations — the ERP has NOT seen
// it yet. Both suppress the ring (the technician has taken the job), but
// only CONFIRMED may write local_jobs.status='Accepted' or auto-respond to
// dispatch; a queued accept that dead-letters is rolled back (see
// rollbackJobAccept) so the job can ring again.
const acceptedJobIds = new Set<string>();
const acceptedRequestIds = new Set<string>();
const queuedJobIds = new Set<string>();
const queuedRequestIds = new Set<string>();

/** Ring-suppression check: confirmed OR queued accept. */
export function isJobAccepted(jobId?: string | null): boolean {
  if (!jobId) return false;
  return acceptedJobIds.has(String(jobId)) || queuedJobIds.has(String(jobId));
}

export function isRequestAccepted(requestId?: string | null): boolean {
  if (!requestId) return false;
  return (
    acceptedRequestIds.has(String(requestId)) ||
    queuedRequestIds.has(String(requestId))
  );
}

export function isJobAcceptQueued(jobId?: string | null): boolean {
  if (!jobId) return false;
  return queuedJobIds.has(String(jobId));
}

function ringMatches(jobId?: string | null, requestId?: string | null): boolean {
  if (!currentRingingJob) return false;
  return (
    (!!jobId && String(currentRingingJob.jobId) === String(jobId)) ||
    (!!requestId && String(currentRingingJob.requestId) === String(requestId))
  );
}

/**
 * Silence the ring while an accept attempt is in flight, returning the
 * ringing snapshot. This is ONLY a temporary mute: the caller must follow
 * with markJobAsAccepted (confirmed), markJobAcceptQueued (offline queue),
 * or rollbackJobAccept (definitive failure, which restores the ring if the
 * job is still this technician's).
 */
export async function silenceRingForAcceptAttempt(): Promise<IncomingJobAlert | null> {
  const snapshot = currentRingingJob;
  if (snapshot) await stopContinuousJobRing();
  return snapshot;
}

/**
 * The accept was written to the offline queue ({ queued: true }) — NOT
 * confirmed by the ERP. Silence the ring (the technician took the job and
 * the queue will deliver), but do NOT touch the local_jobs cache and do
 * NOT auto-respond to dispatch: both happen only once the queued accept
 * actually lands (sync drain success -> markJobAsAccepted). If the queued
 * accept dead-letters, rollbackJobAccept un-marks and re-rings.
 */
export async function markJobAcceptQueued(
  jobId?: string | null,
  requestId?: string | null
) {
  if (jobId) queuedJobIds.add(String(jobId));
  if (requestId) queuedRequestIds.add(String(requestId));
  if (ringMatches(jobId, requestId)) {
    await stopContinuousJobRing().catch((err) => {
      console.warn("[markJobAcceptQueued] stopContinuousJobRing error:", err);
    });
  }
}

/**
 * Rehydrate queued-accept marks from pending_mutations so an app restart
 * while an accept is still queued does not re-ring the job. Dead-lettered
 * rows are excluded — those accepts were definitively rejected and the job
 * must be allowed to ring again.
 */
export async function loadQueuedAccepts(): Promise<void> {
  try {
    const { getDatabase } = await import("@/db/database");
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ endpoint: string; payloadJson: string }>(
      `SELECT endpoint, payloadJson FROM pending_mutations
       WHERE COALESCE(deadLetter, 0) = 0
       ORDER BY createdAt ASC LIMIT 200`
    );
    for (const row of rows) {
      let payload: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(row.payloadJson);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          payload = parsed as Record<string, unknown>;
        }
      } catch {
        continue;
      }
      if (payload.action === "accept") {
        const m = row.endpoint.match(/\/api\/jobs\/([^/?]+)/);
        if (m) queuedJobIds.add(decodeURIComponent(m[1]));
      } else if (payload.action === "batch_accept" && Array.isArray(payload.jobIds)) {
        for (const id of payload.jobIds) {
          if (typeof id === "string" && id) queuedJobIds.add(id);
        }
      } else if (
        payload.actionStatus === "accepted" &&
        row.endpoint.includes("/api/mobile/requests/")
      ) {
        const m = row.endpoint.match(/\/api\/mobile\/requests\/([^/?]+)\/respond/);
        if (m) queuedRequestIds.add(decodeURIComponent(m[1]));
      }
    }
  } catch (err) {
    console.warn("[loadQueuedAccepts] error:", err);
  }
}

function errorStatus(err: unknown): number | undefined {
  const e = err as
    | { status?: unknown; response?: { status?: unknown } }
    | null
    | undefined;
  if (typeof e?.status === "number") return e.status;
  if (typeof e?.response?.status === "number") return e.response.status;
  return undefined;
}

/**
 * Respond to a dispatch request, queueing the response in
 * pending_mutations when it cannot reach the ERP (network failure / 5xx)
 * so it retries on drain and dead-letters visibly instead of being
 * silently lost. A definitive 4xx (e.g. already responded) is NOT queued —
 * retrying can never succeed — and is rethrown for the caller to surface.
 */
export async function respondOrQueueDispatch(
  requestId: string,
  payload: {
    employeeId: string;
    actionStatus: "accepted" | "rejected" | "acknowledged";
    notes?: string;
    etaMinutes?: number;
  }
): Promise<"sent" | "queued"> {
  const { respondToRequest } = await import("@/services/requestsService");
  try {
    await respondToRequest(requestId, payload);
    if (payload.actionStatus === "accepted") {
      acceptedRequestIds.add(String(requestId));
      queuedRequestIds.delete(String(requestId));
    }
    return "sent";
  } catch (err) {
    const status = errorStatus(err);
    const definitive =
      status !== undefined &&
      status >= 400 &&
      status < 500 &&
      status !== 408 &&
      status !== 429;
    if (definitive) throw err;
    const { enqueueMutation } = await import("@/services/syncService");
    await enqueueMutation({
      endpoint: `/api/mobile/requests/${requestId}/respond`,
      method: "POST",
      payload,
      // Stable key: repeat attempts replace the pending row instead of
      // stacking duplicates, and the drain replay reuses it.
      idempotencyKey: `dispatch-respond-${requestId}-${payload.actionStatus}`,
    });
    if (payload.actionStatus === "accepted") {
      queuedRequestIds.add(String(requestId));
    }
    console.warn(
      "[respondOrQueueDispatch] response queued for retry:",
      requestId,
      err
    );
    return "queued";
  }
}

/**
 * Undo a queued/confirmed accept mark after a DEFINITIVE failure (online
 * rejection, or the queued accept dead-lettered): un-mark, restore the
 * local cache to Assigned (only where we had written Accepted), restore
 * the silenced ring snapshot, then re-check with the ERP — a successful
 * watcher fetch stops the ring again if the job is no longer this
 * technician's, and starts it if it still is. A failed fetch leaves the
 * restored ring alone (unknown state never silences).
 */
export async function rollbackJobAccept(
  jobId?: string | null,
  requestId?: string | null,
  employeeId?: string | null,
  snapshot?: IncomingJobAlert | null
) {
  if (jobId) {
    acceptedJobIds.delete(String(jobId));
    queuedJobIds.delete(String(jobId));
  }
  if (requestId) {
    acceptedRequestIds.delete(String(requestId));
    queuedRequestIds.delete(String(requestId));
  }
  if (jobId) {
    try {
      const { getDatabase } = await import("@/db/database");
      const db = await getDatabase();
      await db.runAsync(
        "UPDATE local_jobs SET status = 'Assigned', updatedAt = ? WHERE id = ? AND status = 'Accepted'",
        [Date.now(), String(jobId)]
      );
    } catch (dbErr) {
      console.warn("[rollbackJobAccept] db error:", dbErr);
    }
  }
  if (
    snapshot &&
    ((jobId && String(snapshot.jobId) === String(jobId)) ||
      (requestId && String(snapshot.requestId) === String(requestId)))
  ) {
    await startContinuousJobRing(snapshot).catch((err) => {
      console.warn("[rollbackJobAccept] re-ring error:", err);
    });
  }
  if (employeeId) await recheckDispatchRing(employeeId);
}

/** Ask the dispatch watcher to re-verify ring state against the ERP. */
export async function recheckDispatchRing(employeeId: string): Promise<void> {
  try {
    const { checkAndAlertNewDispatches } = await import(
      "@/services/jobDispatchWatcher"
    );
    await checkAndAlertNewDispatches(employeeId);
  } catch (err) {
    // Unknown state: leave any active/restored ring as-is.
    console.warn("[recheckDispatchRing] error:", err);
  }
}

/**
 * Marks a job/request as CONFIRMED accepted. Call ONLY after the ERP has
 * the accept: the transition responded successfully, the queued accept
 * landed on drain, or a live fetch showed the job past Assigned
 * (observedStatus). Never call before/without confirmation — use
 * markJobAcceptQueued for an offline-queued accept. Stops the ring if it
 * is ringing for this job/request, writes the truthful status to the
 * local cache, and auto-responds to pending dispatch requests (queued
 * for retry on failure, never silently dropped).
 */
export async function markJobAsAccepted(
  jobId?: string | null,
  requestId?: string | null,
  employeeId?: string | null,
  opts?: { observedStatus?: string }
) {
  // A live fetch still showing Assigned proves nothing was accepted.
  if (opts?.observedStatus === "Assigned") return;
  try {
    if (jobId) {
      acceptedJobIds.add(String(jobId));
      queuedJobIds.delete(String(jobId));
    }
    if (requestId) {
      acceptedRequestIds.add(String(requestId));
      queuedRequestIds.delete(String(requestId));
    }

    // 1. Silence the ring if it is ringing for THIS job/request (a ring
    //    for a different assigned job must keep going).
    if (ringMatches(jobId, requestId)) {
      await stopContinuousJobRing().catch((err) => {
        console.warn("[markJobAsAccepted] stopContinuousJobRing error:", err);
      });
    }

    // 2. Update local SQLite cache with the truthful status: the observed
    //    server status when known, else Accepted (post-transition).
    if (jobId) {
      try {
        const { getDatabase } = await import("@/db/database");
        const db = await getDatabase();
        await db.runAsync(
          "UPDATE local_jobs SET status = ?, updatedAt = ? WHERE id = ?",
          [opts?.observedStatus ?? "Accepted", Date.now(), String(jobId)]
        );
      } catch (dbErr) {
        console.warn("[markJobAsAccepted] db error:", dbErr);
      }
    }

    // 3. Auto-respond to any pending dispatch requests tied to this jobId
    //    so the ERP doesn't keep them pending. Failures queue for retry
    //    (respondOrQueueDispatch); a definitive 4xx (already responded)
    //    is logged, not queued.
    if (employeeId && jobId) {
      try {
        const { fetchRequests } = await import("@/services/requestsService");
        const res = await fetchRequests(employeeId);
        const pendingReqs = (res.requests || []).filter((r) => {
          if (r.actionStatus !== "pending") return false;
          try {
            if (!r.payloadJson) return false;
            const p = JSON.parse(r.payloadJson) as { jobId?: string };
            return String(p.jobId) === String(jobId);
          } catch {
            return false;
          }
        });
        for (const req of pendingReqs) {
          try {
            await respondOrQueueDispatch(req.id, {
              employeeId,
              actionStatus: "accepted",
              notes: "Auto-accepted with job",
            });
          } catch (respondErr) {
            console.warn(
              "[markJobAsAccepted] dispatch auto-response rejected:",
              req.id,
              respondErr
            );
          }
        }
      } catch (reqErr) {
        // Could not even list pending requests (offline): they stay
        // pending on the ERP and the dispatch watcher retries the
        // auto-response on its next successful tick.
        console.warn("[markJobAsAccepted] req error:", reqErr);
      }
    }
  } catch (err) {
    console.warn("[markJobAsAccepted] global error:", err);
  }
}

export function isJobRinging(): boolean {
  return ringInterval !== null;
}

export function getCurrentRingingJob(): IncomingJobAlert | null {
  return currentRingingJob;
}

/**
 * Configures the global audio session to ALWAYS play audio even when the
 * device is in silent mode, mute switch is ON, or on vibrate.
 */
export async function configureAudioForCriticalAlerts() {
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: "doNotMix",
    });
  } catch (err) {
    console.warn("[jobRing] setAudioModeAsync error:", err);
  }
}

async function playJobRingAudio() {
  // 1. Native Android alarm service — plays at MAX ALARM stream volume,
  //    bypasses silent/vibrate/DND, survives app kill and phone lock.
  startNativeAlarm();

  // 2. JS-layer expo-audio as backup (covers foreground + iOS)
  await configureAudioForCriticalAlerts();
  try {
    if (!activeAudioPlayer) {
      activeAudioPlayer = createAudioPlayer(require("@/assets/sounds/ringtone.mp3"), {
        keepAudioSessionActive: true,
      });
      activeAudioPlayer.loop = true;
      activeAudioPlayer.volume = 1.0;
      activeAudioPlayer.play();
    } else {
      activeAudioPlayer.loop = true;
      activeAudioPlayer.volume = 1.0;
      if (!activeAudioPlayer.playing) {
        activeAudioPlayer.play();
      }
    }
  } catch (err) {
    console.warn("[jobRing] expo-audio play error:", err);
  }
}

function stopJobRingAudio() {
  // Stop native Android alarm service first (ALARM stream)
  try {
    stopNativeAlarm();
  } catch (err) {
    console.warn("[jobRing] stopNativeAlarm error:", err);
  }

  if (activeAudioPlayer) {
    const player = activeAudioPlayer;
    activeAudioPlayer = null;
    try {
      player.pause();
    } catch (err) {
      console.warn("[jobRing] expo-audio pause error:", err);
    }
    try {
      player.remove();
    } catch (err) {
      console.warn("[jobRing] expo-audio remove error:", err);
    }
  }
}

/** Long ring + vibrate; alarm stream so it can play on silent / locked / app closed. */
export async function ensureJobAssignmentChannel() {
  if (Platform.OS !== "android") return;
  try {
    await Notifications.setNotificationChannelAsync(JOB_RING_CHANNEL, {
      name: "New job assignment (Critical)",
      description: "Continuous ring when a job is assigned until accepted.",
      importance: Notifications.AndroidImportance.MAX,
      sound: JOB_RING_SOUND,
      vibrationPattern: VIBRATION_PATTERN,
      enableVibrate: true,
      enableLights: true,
      showBadge: true,
      bypassDnd: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      lightColor: "#0D7A5F",
      audioAttributes: alarmAudio,
    });
  } catch (err) {
    console.warn("[jobRing] setNotificationChannelAsync error", err);
  }
}

export async function ensureUrgentChannel() {
  if (Platform.OS !== "android") return;
  try {
    await Notifications.setNotificationChannelAsync(URGENT_CHANNEL, {
      name: "Parts & urgent alerts",
      description: "Parts ready, discounts, and other important job updates.",
      importance: Notifications.AndroidImportance.MAX,
      sound: ALERT_SOUND,
      vibrationPattern: [0, 500, 200, 500, 200, 800],
      enableVibrate: true,
      enableLights: true,
      showBadge: true,
      bypassDnd: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      lightColor: "#0D7A5F",
      audioAttributes: alarmAudio,
    });
  } catch (err) {
    console.warn("[urgentChannel] error", err);
  }
}

export async function ensureGeneralChannel() {
  if (Platform.OS !== "android") return;
  try {
    await Notifications.setNotificationChannelAsync(GENERAL_CHANNEL, {
      name: "Workman alerts",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
      enableVibrate: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      lightColor: "#0D7A5F",
    });
  } catch (err) {
    console.warn("[generalChannel] error", err);
  }
}

async function fireRingTick(job: IncomingJobAlert) {
  if (isJobAccepted(job.jobId) || isRequestAccepted(job.requestId)) {
    void stopContinuousJobRing();
    return;
  }

  try {
    // Continuous hardware vibration (true = repeats until cancelled on Android)
    Vibration.vibrate(VIBRATION_PATTERN, true);

    await Notifications.scheduleNotificationAsync({
      identifier: RING_NOTIFICATION_ID,
      content: {
        title: job.title || "🚨 NEW JOB ASSIGNED",
        body: job.body || "Ringing until accepted — tap to open and accept.",
        sound: JOB_RING_SOUND,
        priority: Notifications.AndroidNotificationPriority.MAX,
        categoryIdentifier: "job_dispatch",
        vibrate: VIBRATION_PATTERN,
        sticky: true,
        autoDismiss: false,
        data: {
          type: "JOB_DISPATCH",
          jobId: job.jobId,
          requestId: job.requestId,
          isLocalRingTick: true,
        },
      },
      trigger:
        Platform.OS === "android"
          ? { channelId: JOB_RING_CHANNEL }
          : null,
    });
  } catch (err) {
    console.warn("[jobRing] fireRingTick error", err);
  }
}

/**
 * Starts continuous beeping and ringtone playback.
 * Guaranteed to play audio via expo-audio (playsInSilentMode: true) even on mute/vibrate.
 * Keeps repeating every 5 seconds until accepted.
 */
export async function startContinuousJobRing(details: IncomingJobAlert) {
  // If already accepted, DO NOT RING!
  if (isJobAccepted(details.jobId) || isRequestAccepted(details.requestId)) {
    return;
  }

  currentRingingJob = details;
  useIncomingJobStore.getState().setRinging(true, details);

  await ensureJobAssignmentChannel();

  // 1. Play native audio through expo-audio with silent mode bypass
  void playJobRingAudio();

  // 2. Fire hardware vibration + full screen / sticky notification
  void fireRingTick(details);

  if (!ringInterval) {
    ringInterval = setInterval(() => {
      if (currentRingingJob) {
        if (
          isJobAccepted(currentRingingJob.jobId) ||
          isRequestAccepted(currentRingingJob.requestId)
        ) {
          void stopContinuousJobRing();
          return;
        }

        // Re-ensure native audio is playing at full volume
        void playJobRingAudio();

        void fireRingTick(currentRingingJob);
      }
    }, 5000);
  }
}

/**
 * Immediately silences and stops the repeating ringtone, native audio & vibration.
 * Clears and cancels all active notifications.
 */
export async function stopContinuousJobRing() {
  try {
    if (ringInterval) {
      clearInterval(ringInterval);
      ringInterval = null;
    }
    currentRingingJob = null;
    try {
      useIncomingJobStore.getState().setRinging(false, null);
    } catch {}

    // 1. Stop native audio playback immediately
    try {
      stopJobRingAudio();
    } catch {}

    // 2. Stop vibration immediately
    try {
      Vibration.cancel();
    } catch {
      /* ignore vibration cancel errors */
    }

    // 3. Cancel scheduled notifications and dismiss active alerts immediately
    try {
      await Notifications.cancelScheduledNotificationAsync(RING_NOTIFICATION_ID);
    } catch {}
    try {
      await Notifications.cancelAllScheduledNotificationsAsync();
    } catch {}
    try {
      await Notifications.dismissNotificationAsync(RING_NOTIFICATION_ID);
    } catch {}
    try {
      await Notifications.dismissAllNotificationsAsync();
    } catch {}
  } catch (err) {
    console.warn("[stopContinuousJobRing] error:", err);
  }
}

/** Convenience single-shot or initial ring invocation */
export async function alertJobAssignment(
  title: string,
  body: string,
  jobId?: string
) {
  if (isJobAccepted(jobId)) return;
  await startContinuousJobRing({
    jobId,
    title,
    body,
  });
}

export async function alertUrgent(
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<boolean> {
  await ensureUrgentChannel();
  await configureAudioForCriticalAlerts();

  try {
    const chime = createAudioPlayer(require("@/assets/sounds/alert_chime.wav"));
    chime.volume = 1.0;
    chime.play();
    setTimeout(() => {
      try {
        chime.remove();
      } catch {}
    }, 4000);
  } catch {
    /* fallback to notification sound */
  }

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: ALERT_SOUND,
        priority: Notifications.AndroidNotificationPriority.HIGH,
        vibrate: [0, 500, 200, 500, 200, 800],
        data: data ?? {},
      },
      trigger:
        Platform.OS === "android"
          ? { channelId: URGENT_CHANNEL }
          : null,
    });
    return true;
  } catch (err) {
    // Report failure so callers don't record the alert as delivered.
    console.warn("[alertUrgent] schedule error:", err);
    return false;
  }
}

export function looksLikeJobAssignment(payload: {
  type?: string;
  title?: string;
  body?: string;
}): boolean {
  const type = String(payload.type ?? "").toUpperCase();
  if (type === "JOB_DISPATCH") return true;
  const t = `${payload.title ?? ""} ${payload.body ?? ""}`.toLowerCase();
  return (
    t.includes("new job") ||
    t.includes("job assigned") ||
    t.includes("job dispatch") ||
    t.includes("assigned to you")
  );
}
