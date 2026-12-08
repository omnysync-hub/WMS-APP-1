import { create } from "zustand";

type SyncState = {
  pendingCount: number;
  /** Audit F2: queued work mutations the server definitively rejected
   * (dead letters). Surfaced in the UI so a dropped offline action is
   * never silent — the technician/office can act on it. */
  failedCount: number;
  isSyncing: boolean;
  lastSyncedAt: number | null;
  /** Hardening A2: set when the local DB had to be deleted + recreated
   * after corruption — queued rows were lost, and the dashboard must say
   * so instead of the loss being silent. */
  dbRecovered: boolean;
  /** Hardening C10: when the jobs list was last served from the offline
   * SQLite cache instead of the network (null = live data). Rendered as
   * an "offline — showing saved jobs" marker so stale data is never
   * presented as current. */
  jobsCacheServedAt: number | null;
  setPendingCount: (n: number) => void;
  setFailedCount: (n: number) => void;
  setSyncing: (v: boolean) => void;
  setLastSyncedAt: (t: number) => void;
  setDbRecovered: (v: boolean) => void;
  setJobsCacheServedAt: (t: number | null) => void;
};

export const useSyncStore = create<SyncState>((set) => ({
  pendingCount: 0,
  failedCount: 0,
  isSyncing: false,
  lastSyncedAt: null,
  dbRecovered: false,
  jobsCacheServedAt: null,
  setPendingCount: (pendingCount) => set({ pendingCount }),
  setFailedCount: (failedCount) => set({ failedCount }),
  setSyncing: (isSyncing) => set({ isSyncing }),
  setLastSyncedAt: (lastSyncedAt) => set({ lastSyncedAt }),
  setDbRecovered: (dbRecovered) => set({ dbRecovered }),
  setJobsCacheServedAt: (jobsCacheServedAt) => set({ jobsCacheServedAt }),
}));
