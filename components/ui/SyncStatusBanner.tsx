import { useEffect, useState } from "react";
import NetInfo from "@react-native-community/netinfo";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { useSyncStore } from "@/store/syncStore";

/**
 * Honest sync/offline status for screens that don't already render
 * their own banners: offline with saved work, sending saved work, or
 * work the server rejected. Read-only — it never triggers a sync, it
 * only makes the existing queue visible (visibility of system status).
 */
export function SyncStatusBanner({ showOffline = true }: { showOffline?: boolean } = {}) {
  const [isOnline, setIsOnline] = useState(true);
  const pendingCount = useSyncStore((s) => s.pendingCount);
  const failedCount = useSyncStore((s) => s.failedCount);
  const isSyncing = useSyncStore((s) => s.isSyncing);

  useEffect(() => {
    let mounted = true;
    void NetInfo.fetch().then((state) => {
      if (mounted) {
        setIsOnline(!!(state.isConnected && state.isInternetReachable !== false));
      }
    });
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOnline(!!(state.isConnected && state.isInternetReachable !== false));
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  if (failedCount > 0) {
    return (
      <InlineBanner
        title={`${failedCount} offline action${failedCount === 1 ? "" : "s"} couldn't be sent`}
        detail="They are kept on this phone instead of being lost. Please tell the office — they can see what needs re-doing."
        tone="error"
      />
    );
  }
  if (!isOnline && showOffline) {
    return (
      <InlineBanner
        title={pendingCount > 0 ? "Offline — work is saved on this phone" : "You're offline"}
        detail={
          pendingCount > 0
            ? `${pendingCount} action${pendingCount === 1 ? "" : "s"} will send automatically when you're back online.`
            : "You can keep working. Anything you save will send when you're back online."
        }
        tone="warn"
      />
    );
  }
  if (pendingCount > 0 || isSyncing) {
    return (
      <InlineBanner
        title={
          pendingCount > 0
            ? `Sending ${pendingCount} saved action${pendingCount === 1 ? "" : "s"}…`
            : "Syncing…"
        }
        detail="Keep the app open for a moment while saved work reaches the office."
        tone="info"
      />
    );
  }
  return null;
}
