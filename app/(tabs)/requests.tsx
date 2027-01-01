import { useCallback, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  RefreshControl,
  Text,
  View,
} from "react-native";
import { SyncStatusBanner } from "@/components/ui/SyncStatusBanner";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";
import { LoadingCards } from "@/components/ui/Skeleton";
import { Redirect } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react-native";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { RequestCard } from "@/components/requests/RequestCard";
import { fetchRequests } from "@/services/requestsService";
import { useAuthStore } from "@/store/authStore";
import {
  markJobAsAccepted,
  respondOrQueueDispatch,
  rollbackJobAccept,
  silenceRingForAcceptAttempt,
} from "@/services/jobAssignmentAlert";
import { toast } from "@/store/toastStore";
import { colors, icon, layout } from "@/constants/theme";
import type { DispatchRequest } from "@/types";

export default function RequestsScreen() {
  const employee = useAuthStore((s) => s.employee);
  const qc = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  const isTechnician = employee?.role === "technician";

  // Audit P1: useLiveRequestsStream used to be mounted here AND in the
  // tabs layout — two 60s invalidation loops refetching the same queries.
  // The layout mount is the single driver now; this screen's query below
  // keeps its own visible-screen refetchInterval, and the services funnel
  // (fetchFunnel) makes repeat fetches cheap cache reads inside the TTL.

  const query = useQuery({
    queryKey: ["requests", employee?.id],
    enabled: !!employee?.id && isTechnician,
    queryFn: () => fetchRequests(employee!.id),
    refetchInterval: 20_000,
    retry: false,
  });

  const mutation = useMutation({
    mutationFn: async (args: {
      id: string;
      actionStatus: "accepted" | "rejected" | "acknowledged";
      notes?: string;
    }) => {
      // Accept: mute the ring during the attempt only, mark confirmed
      // after the ERP answers, queue the response honestly offline,
      // and roll back (re-ring if still pending) on definitive failure.
      const snapshot =
        args.actionStatus === "accepted"
          ? await silenceRingForAcceptAttempt()
          : null;
      try {
        const outcome = await respondOrQueueDispatch(args.id, {
          employeeId: employee!.id,
          actionStatus: args.actionStatus,
          notes: args.notes,
          etaMinutes: args.actionStatus === "accepted" ? 15 : undefined,
        });
        if (args.actionStatus === "accepted" && outcome === "sent") {
          await markJobAsAccepted(undefined, args.id, employee?.id);
        }
        return outcome;
      } catch (err) {
        if (args.actionStatus === "accepted") {
          await rollbackJobAccept(undefined, args.id, employee?.id, snapshot);
        }
        throw err;
      }
    },
    onSuccess: (outcome, args) => {
      if (args.actionStatus === "accepted" && outcome === "queued") {
        toast(
          "Accept queued on this phone — not sent yet. It'll send when you're back online.",
          "error"
        );
      }
      qc.invalidateQueries({ queryKey: ["requests"] });
      qc.invalidateQueries({ queryKey: ["jobs"] });
    },
  });

  async function act(
    id: string,
    actionStatus: "accepted" | "rejected" | "acknowledged"
  ) {
    setBusyId(id);
    try {
      await mutation.mutateAsync({
        id,
        actionStatus,
        notes: actionStatus === "accepted" ? "En route" : undefined,
      });
    } catch (e: unknown) {
      Alert.alert("Failed", e instanceof Error ? e.message : "Could not respond");
    } finally {
      setBusyId(null);
    }
  }

  // What needs an answer comes first; the server's order is kept inside each part.
  const { alerts, waiting } = useMemo(() => {
    const all = query.data?.requests ?? [];
    const needsAnswer = (item: DispatchRequest) => item.actionStatus === "pending" && item.actionRequired;
    const first = all.filter(needsAnswer);
    return { alerts: [...first, ...all.filter((item) => !needsAnswer(item))], waiting: first.length };
  }, [query.data]);

  // Hardening B8: stable renderItem + memoised RequestCard — the inline
  // closure used to change identity every render, defeating FlatList's
  // windowing and re-rendering every visible card on each 20s poll.
  const renderRequest = useCallback(
    ({ item, index }: { item: DispatchRequest; index: number }) => (
      <>
        {index === waiting && index > 0 ? <SectionHeader small title="Earlier" /> : null}
        <RequestCard
          request={item}
          busy={busyId === item.id}
          onAccept={() => void act(item.id, "accepted")}
          onDecline={() => void act(item.id, "rejected")}
          onAck={() => void act(item.id, "acknowledged")}
        />
      </>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busyId, employee?.id, waiting]
  );

  if (employee && !isTechnician) {
    return <Redirect href="/(tabs)/attendance" />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingHorizontal: layout.screen, paddingTop: layout.screenTop }}>
      <ScreenHeader clean title="Alerts" subtitle={waiting > 0 ? `${waiting} ${waiting === 1 ? "needs" : "need"} an answer.` : "New jobs, parts ready and discount updates."} />
      <SyncStatusBanner />

      {query.isLoading ? (
        <LoadingCards label="Loading alerts…" count={3} />
      ) : query.isError ? (
        <>
          <InlineBanner title="Couldn't load alerts" detail="Check your connection, then try again. New job alerts will also arrive by notification." tone="error" />
          <Button title="Try again" onPress={() => void query.refetch()} />
        </>
      ) : (
        <FlatList
          data={alerts}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => query.refetch()}
              tintColor={colors.focus}
              colors={[colors.focus]}
              progressBackgroundColor={colors.surfaceElevated}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon={<Bell size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />}
              title="No pending alerts"
              message="New jobs, parts-ready notes, and discount updates will appear here."
              actionTitle="Refresh alerts"
              onAction={() => void query.refetch()}
            />
          }
          contentContainerStyle={{ paddingBottom: layout.screenBottom }}
          renderItem={renderRequest}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={7}
          removeClippedSubviews
        />
      )}
    </View>
  );
}
