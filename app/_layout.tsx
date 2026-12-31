import "@/services/telemetryBackgroundTask";
import "@/services/backgroundNotificationTask";
import "../global.css";
import { useEffect, type ReactNode } from "react";
import { AppState, InteractionManager } from "react-native";
import { Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useAuthStore } from "@/store/authStore";
import { initDatabase } from "@/db/database";
import { ToastHost } from "@/components/ui/ToastHost";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import {
  attachPushListeners,
  ensureAndroidChannels,
  registerForPushNotifications,
} from "@/services/pushNotificationService";
import { startJobDispatchWatcher } from "@/services/jobDispatchWatcher";
import { retryPendingTelemetryStop } from "@/services/telemetryService";
import { processSyncQueue } from "@/services/syncService";
import { configureAudioForCriticalAlerts } from "@/services/jobAssignmentAlert";
import { ensureDevSession } from "@/services/authService";
import { resumeTechnicianLocationOnLaunch } from "@/services/technicianLocationGate";
import { SKIP_LOGIN } from "@/constants/dev";
import { colors, motion, type } from "@/constants/theme";
import { LocationEnforcementGate } from "@/components/location/LocationEnforcementGate";
import { IncomingJobRingBanner } from "@/components/job/IncomingJobRingBanner";
import { AppErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { UpdateGate } from "@/components/updates/UpdateGate";
import { MinVersionGate } from "@/components/updates/MinVersionGate";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Hardening B17: the inherited default used to be retry: 1 — on a
      // dead 2G link every failing screen silently doubled its requests
      // (30s+ per attempt). Screens that want a retry opt in explicitly.
      retry: false,
      staleTime: 60_000,
    },
  },
});

function Bootstrap({ children }: { children: ReactNode }) {
  const hydrate = useAuthStore((s) => s.hydrate);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const employee = useAuthStore((s) => s.employee);
  const router = useRouter();
  useNetworkStatus();

  useEffect(() => {
    // Hardening A7: every bootstrap step is individually guarded — one
    // failing subsystem (audio, channels, push, location) must never
    // reject into the void or block the others on a cheap phone.
    void initDatabase().catch(() => {});
    // Audit fix 5(d): if a previous clock-out could not confirm GPS
    // tracking stopped, retry the stop on every launch — tracking is
    // on-shift only, so an unconfirmed stop is never left to chance.
    void retryPendingTelemetryStop().catch(() => {});
    // Drain the offline queue on app start and whenever the app returns to
    // the foreground — previously it only drained on a NetInfo transition,
    // so queued actions could sit unsent for a whole session.
    void processSyncQueue();
    const syncSub = AppState.addEventListener("change", (s) => {
      if (s === "active") void processSyncQueue();
    });
    // Hardening B2: audio-mode setup and notification-channel creation are
    // not needed for the first interactive frame — defer them until after
    // the first screen has painted and settled instead of racing DB init,
    // hydrate and the first queries for the same cold-start milliseconds.
    const deferred = InteractionManager.runAfterInteractions(() => {
      void configureAudioForCriticalAlerts().catch(() => {});
      void ensureAndroidChannels().catch(() => {});
    });
    void (async () => {
      try {
        await hydrate();
        if (SKIP_LOGIN) await ensureDevSession();
        const { employee: emp, isAuthenticated: ok } = useAuthStore.getState();
        if (ok && emp?.role === "technician" && emp.id) {
          // OS permission dialogs only — never show the old policy screen.
          await resumeTechnicianLocationOnLaunch(emp.id);
        }
      } catch {
        // hydrate() already degrades to the login screen on failure; a
        // throw from the dev-session/location steps must not surface as
        // an unhandled rejection at root.
      }
    })();
    // Hardening B1: face-model bootstrap (9.5 MB of file copies, possibly
    // a HuggingFace download) no longer runs on EVERY cold start — it
    // moved into warmFaceModels(), which attendance and enrolment already
    // call when face is actually about to be used.
    return () => {
      syncSub.remove();
      deferred.cancel();
    };
  }, [hydrate, router]);

  useEffect(() => {
    const detach = attachPushListeners();
    if (isAuthenticated && employee?.id) {
      // Hardening A7: push registration failing (no Play services on a
      // cheap import handset, OEM push restrictions) must never be an
      // unhandled rejection.
      void registerForPushNotifications(employee.id).catch(() => {});
    }
    return detach;
  }, [isAuthenticated, employee?.id]);

  useEffect(() => {
    if (!isAuthenticated || !employee?.id || employee.role !== "technician") return;
    return startJobDispatchWatcher(employee.id, (alertsFired) => {
      // Only invalidate when the watcher actually surfaced something new.
      // This callback used to invalidate ["requests"] on EVERY tick: the
      // watcher ticks every 30s (plus SSE events and every AppState
      // foreground), and each invalidation refetched the requests query on
      // whichever tab was mounted — on top of the requests+jobs fetches the
      // watcher itself had just made to reach that decision. That was a
      // guaranteed duplicate fetch every 30s for the whole session.
      // With no new alerts there is nothing new for the badge/list to show;
      // screens still refresh on their own focus/stale cycle (60s staleTime).
      if (alertsFired > 0) {
        queryClient.invalidateQueries({ queryKey: ["requests", employee.id] });
        queryClient.invalidateQueries({ queryKey: ["jobs"] });
      }
    });
  }, [isAuthenticated, employee?.id, employee?.role]);

  return <>{children}</>;
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
      <QueryClientProvider client={queryClient}>
        {/* OTA gate (2026-12-08): once per cold start, before Bootstrap
            mounts anything, a published update is applied behind the
            professional update screen. Every failure path falls through
            to the app on the current version — see UpdateGate. It wraps
            Bootstrap (not the other way round) so no screen, watcher or
            gate below can race the update screen. */}
        <UpdateGate>
        <Bootstrap>
          <StatusBar style="light" />
          {/* Hardening A1: app-level error boundary — a render throw in
              any screen or overlay degrades to a recovery card (with a
              query reset) instead of unmounting the whole app. Hot
              screens additionally wrap themselves via withErrorBoundary
              so a crash stays on that screen. */}
          <AppErrorBoundary
            label="the app"
            onReset={() => void queryClient.invalidateQueries()}
          >
          {/* Minimum-version gate (2026-12-11): if the ERP's appConfig
              declares a newer minimum native build than this install,
              show the reinstall screen instead of a silently broken app.
              No minimum declared = renders children untouched. */}
          <MinVersionGate>
          <Stack
            screenOptions={{
              // Familiar platform motion (Jakob's law): push screens slide
              // in from the right, sheets rise from the bottom, both in
              // the 220ms band so navigation feels instant, not theatrical.
              animation: "slide_from_right",
              animationDuration: motion.base,
              gestureEnabled: true,
              headerStyle: { backgroundColor: colors.background },
              headerTintColor: colors.text,
              headerTitleStyle: { ...type.heading },
              headerBackTitleStyle: { fontSize: 15 },
              headerShadowVisible: false,
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
            <Stack.Screen name="(auth)/switch-tenant" options={{ title: "Connection settings" }} />
            <Stack.Screen name="leaves/apply" options={{ title: "Apply for leave", presentation: "modal", animation: "slide_from_bottom", gestureEnabled: true }} />
            <Stack.Screen name="leaves/[id]" options={{ title: "Leave detail" }} />
            <Stack.Screen name="jobs/[id]" options={{ title: "Job details" }} />
            <Stack.Screen
              name="jobs/inventory-request"
              options={{ title: "Need parts", presentation: "modal", animation: "slide_from_bottom", gestureEnabled: true }}
            />
            <Stack.Screen name="jobs/pause-modal" options={{ title: "Pause for today", presentation: "modal", animation: "slide_from_bottom", gestureEnabled: true }} />
            <Stack.Screen name="jobs/complete-modal" options={{ title: "Finish & payment", presentation: "modal", animation: "slide_from_bottom", gestureEnabled: true }} />
            <Stack.Screen name="jobs/discount-modal" options={{ title: "Ask for discount", presentation: "modal", animation: "slide_from_bottom", gestureEnabled: true }} />
            <Stack.Screen name="jobs/add-services" options={{ title: "Add services", presentation: "modal", animation: "slide_from_bottom", gestureEnabled: true }} />
            <Stack.Screen name="projects/index" options={{ title: "Projects" }} />
            <Stack.Screen name="projects/[id]/index" options={{ title: "Project" }} />
            <Stack.Screen name="projects/[id]/tasks" options={{ title: "Tasks" }} />
            <Stack.Screen name="projects/[id]/progress" options={{ title: "Today's work" }} />
            <Stack.Screen name="projects/[id]/material" options={{ title: "Material" }} />
            <Stack.Screen name="projects/[id]/tools" options={{ title: "Tools" }} />
            <Stack.Screen name="projects/[id]/petty" options={{ title: "Petty cash" }} />
            <Stack.Screen name="projects/[id]/expenses" options={{ title: "I paid from my pocket" }} />
            <Stack.Screen name="projects/[id]/drawings" options={{ title: "Drawings" }} />
            <Stack.Screen name="projects/[id]/finish" options={{ title: "Finish the work" }} />
            <Stack.Screen name="enrollment/index" options={{ title: "Face setup" }} />
            <Stack.Screen name="expenses/new" options={{ title: "Log expense", presentation: "modal", animation: "slide_from_bottom", gestureEnabled: true }} />
          </Stack>
          <ToastHost />
          <LocationEnforcementGate />
          <IncomingJobRingBanner />
          </MinVersionGate>
          </AppErrorBoundary>
        </Bootstrap>
        </UpdateGate>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
