import { create } from "zustand";
import * as SecureStore from "expo-secure-store";

/**
 * Telemetry (GPS tracking) health, surfaced to the UI.
 *
 * Audit fix 5(d): start/stop failures used to be swallowed — a technician
 * could clock in with tracking silently dead, or clock out with GPS still
 * running (breaching the on-shift-only rule) and nobody ever knew. Every
 * start/stop attempt in services/telemetryService now records its outcome
 * here, and the dashboard renders a banner for the failure states. The
 * attendance screen can subscribe to the same store.
 *
 * States:
 *  - "unknown":      no start/stop attempt yet this session.
 *  - "running":      background location updates confirmed started.
 *  - "start-failed": on shift but tracking could not start (`reason` says
 *                    why, in developer terms — UI copy stays plain).
 *  - "stopped":      location updates confirmed stopped.
 *  - "stop-failed":  clocked out / signed out but the OS task could not be
 *                    confirmed stopped after bounded retries. Persisted
 *                    (see below) so the warning survives an app restart
 *                    and the stop is retried on next launch.
 */
export type TelemetryState =
  | "unknown"
  | "running"
  | "start-failed"
  | "stopped"
  | "stop-failed";

type TelemetryStatusStore = {
  state: TelemetryState;
  /** Developer-facing detail for the current state (never shown raw). */
  reason: string | null;
  /** Epoch ms of the last recorded outcome, null before the first. */
  updatedAt: number | null;
  setStatus: (state: TelemetryState, reason?: string | null) => void;
};

export const useTelemetryStatusStore = create<TelemetryStatusStore>((set) => ({
  state: "unknown",
  reason: null,
  updatedAt: null,
  setStatus: (state, reason = null) => set({ state, reason, updatedAt: Date.now() }),
}));

/** Record a telemetry outcome from non-React code (services). */
export function setTelemetryStatus(state: TelemetryState, reason?: string | null) {
  useTelemetryStatusStore.getState().setStatus(state, reason ?? null);
}

export function getTelemetryStatus(): { state: TelemetryState; reason: string | null } {
  const { state, reason } = useTelemetryStatusStore.getState();
  return { state, reason };
}

/**
 * Persisted "stop not yet confirmed" marker. Written when stopTelemetry()
 * exhausts its retries, cleared only when a stop is confirmed. On the next
 * launch the marker re-raises the stop-failed banner (hydrate below) and
 * telemetryService retries the stop — GPS must never quietly outlive a
 * shift across restarts.
 */
const KEY_TELEMETRY_STOP_PENDING = "wms_telemetry_stop_pending";

export async function markTelemetryStopPending(): Promise<void> {
  await SecureStore.setItemAsync(KEY_TELEMETRY_STOP_PENDING, "1").catch(() => {});
}

export async function clearTelemetryStopPending(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY_TELEMETRY_STOP_PENDING).catch(() => {});
}

export async function isTelemetryStopPending(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(KEY_TELEMETRY_STOP_PENDING)) === "1";
  } catch {
    return false;
  }
}

/**
 * Seed the in-memory store from the persisted stop-pending marker (call on
 * screen mount / launch). Only fills an "unknown" state — a fresher
 * outcome recorded this session always wins.
 */
export async function hydrateTelemetryStatus(): Promise<void> {
  if (useTelemetryStatusStore.getState().state !== "unknown") return;
  if (await isTelemetryStopPending()) {
    // Re-check: a start/stop may have landed while the read was in flight.
    if (useTelemetryStatusStore.getState().state === "unknown") {
      setTelemetryStatus("stop-failed", "stop-unconfirmed-from-previous-session");
    }
  }
}
