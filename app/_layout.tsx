import "@/services/telemetryBackgroundTask";
import "@/services/backgroundNotificationTask";
import "../global.css";
import { useEffect, type ReactNode } from "react";
import { AppState } from "react-native";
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
import { processSyncQueue } from "@/services/syncService";
import { configureAudioForCriticalAlerts } from "@/services/jobAssignmentAlert";
import { bootstrapFaceModels } from "@/services/face/modelBootstrap";
import { ensureDevSession } from "@/services/authService";
import { resumeTechnicianLocationOnLaunch } from "@/services/technicianLocationGate";
import { SKIP_LOGIN } from "@/constants/dev";
import { colors } from "@/constants/theme";
import { LocationEnforcementGate } from "@/components/location/LocationEnforcementGate";
import { IncomingJobRingBanner } from "@/components/job/IncomingJobRingBanner";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 60_000 },
  },
});

function Bootstrap({ children }: { children: ReactNode }) {
  const hydrate = useAuthStore((s) => s.hydrate);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const employee = useAuthStore((s) => s.employee);
  const router = useRouter();
  useNetworkStatus();

  useEffect(() => {
    void initDatabase();
    // Drain the offline queue on app start and whenever the app returns to
    // the foreground — previously it only drained on a NetInfo transition,
    // so queued actions could sit unsent for a whole session.
    void processSyncQueue();
    const syncSub = AppState.addEventListener("change", (s) => {
      if (s === "active") void processSyncQueue();
    });
    void configureAudioForCriticalAlerts();
    void ensureAndroidChannels();
    void (async () => {
      await hydrate();
      if (SKIP_LOGIN) await ensureDevSession();
      const { employee: emp, isAuthenticated: ok } = useAuthStore.getState();
      if (ok && emp?.role === "technician" && emp.id) {
        // OS permission dialogs only — never show the old policy screen.
        await resumeTechnicianLocationOnLaunch(emp.id);
      }
    })();
    void bootstrapFaceModels();
    return () => syncSub.remove();
  }, [hydrate, router]);

  useEffect(() => {
    const detach = attachPushListeners();
    if (isAuthenticated && employee?.id) {
      void registerForPushNotifications(employee.id);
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
        <Bootstrap>
          <StatusBar style="light" />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.surface },
              headerTintColor: colors.text,
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
            <Stack.Screen name="(auth)/switch-tenant" options={{ title: "Server" }} />
            <Stack.Screen name="leaves/apply" options={{ title: "Apply Leave", presentation: "modal" }} />
            <Stack.Screen name="leaves/[id]" options={{ title: "Leave Detail" }} />
            <Stack.Screen name="jobs/[id]" options={{ title: "Job details" }} />
            <Stack.Screen
              name="jobs/inventory-request"
              options={{ title: "Need parts", presentation: "modal" }}
            />
            <Stack.Screen name="jobs/pause-modal" options={{ title: "Pause for today", presentation: "modal" }} />
            <Stack.Screen name="jobs/complete-modal" options={{ title: "Finish & payment", presentation: "modal" }} />
            <Stack.Screen name="jobs/discount-modal" options={{ title: "Ask discount", presentation: "modal" }} />
            <Stack.Screen name="jobs/add-services" options={{ title: "Add services", presentation: "modal" }} />
            <Stack.Screen name="enrollment/index" options={{ title: "Face Enrollment" }} />
            <Stack.Screen name="expenses/new" options={{ title: "Log expense", presentation: "modal" }} />
          </Stack>
          <ToastHost />
          <LocationEnforcementGate />
          <IncomingJobRingBanner />
        </Bootstrap>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
