import { create } from "zustand";

type SyncState = {
  pendingCount: number;
  /** Audit F2: queued work mutations the server definitively rejected
   * (dead letters). Surfaced in the UI so a dropped offline action is
   * never silent — the technician/office can act on it. */
  failedCount: number;
  isSyncing: boolean;
  lastSyncedAt: number | null;
  setPendingCount: (n: number) => void;
  setFailedCount: (n: number) => void;
  setSyncing: (v: boolean) => void;
  setLastSyncedAt: (t: number) => void;
};

export const useSyncStore = create<SyncState>((set) => ({
  pendingCount: 0,
  failedCount: 0,
  isSyncing: false,
  lastSyncedAt: null,
  setPendingCount: (pendingCount) => set({ pendingCount }),
  setFailedCount: (failedCount) => set({ failedCount }),
  setSyncing: (isSyncing) => set({ isSyncing }),
  setLastSyncedAt: (lastSyncedAt) => set({ lastSyncedAt }),
}));
