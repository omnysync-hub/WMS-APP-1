import { useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, HardHat } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Badge } from "@/components/projects/kit";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { PressableScale } from "@/components/ui/PressableScale";
import { LoadingCards } from "@/components/ui/Skeleton";
import { TextField } from "@/components/ui/TextField";
import { colors, icon, layout, motion, space, type } from "@/constants/theme";
import { isFinished, isWorking, stageLabel } from "@/lib/projectText";
import { fetchMyProjects } from "@/services/projectsService";
import { useAuthStore } from "@/store/authStore";
import type { SiteProject } from "@/types/projects";

/** Shared by the list, the Home card and check-in, so all three agree. */
export function useMyProjects() {
  const id = useAuthStore((s) => s.employee?.id);
  return useQuery({
    queryKey: ["projects", id],
    enabled: !!id,
    queryFn: ({ signal }) => fetchMyProjects(signal),
    retry: false,
  });
}

export const tasksToAccept = (n: number) => (n === 1 ? "1 new task to accept" : `${n} new tasks to accept`);

export function ProjectsHome() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const query = useMyProjects();
  const [search, setSearch] = useState("");
  const [showFinished, setShowFinished] = useState(false);
  const [pulling, setPulling] = useState(false);

  const { open, finished } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = (query.data ?? []).filter(
      (p) => !q || `${p.name} ${p.projectNumber ?? ""} ${p.customer?.name ?? ""} ${p.siteAddress ?? ""}`.toLowerCase().includes(q)
    );
    // Waiting for me first, then running work, then the rest.
    const rank = (p: SiteProject) => (p.pendingTaskAccepts ? 0 : isWorking(p) ? 1 : 2);
    return {
      open: rows.filter((p) => !isFinished(p)).sort((a, b) => rank(a) - rank(b)),
      finished: rows.filter(isFinished),
    };
  }, [query.data, search]);

  const total = query.data?.length ?? 0;
  const card = (p: SiteProject, index: number) => (
    <PressableScale key={p.id} accessibilityLabel={`Open ${p.name}`} onPress={() => router.push(`/projects/${p.id}` as never)}>
      <Card entranceDelay={Math.min(index, 5) * motion.stagger}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={2} style={{ color: colors.text, ...type.heading }}>{p.name}</Text>
            <Text numberOfLines={1} style={{ color: colors.textMuted, marginTop: space.xxs, ...type.bodySmall }}>
              {[p.customer?.name, p.siteAddress].filter(Boolean).join(" · ") || p.projectNumber}
            </Text>
          </View>
          <ChevronRight size={icon.row} color={colors.textDim} />
        </View>
        <View style={{ marginTop: space.md }}>
          <Badge label={p.pendingTaskAccepts ? { text: tasksToAccept(p.pendingTaskAccepts), tone: "Pending" } : stageLabel(p.stage)} />
        </View>
      </Card>
    </PressableScale>
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingBottom: layout.screenBottom + insets.bottom }}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl refreshing={pulling} tintColor={colors.focus} onRefresh={() => { setPulling(true); void query.refetch().finally(() => setPulling(false)); }} />
      }
    >
      {query.isError ? (
        <View style={{ marginBottom: space.lg }}>
          <InlineBanner tone="error" title="Could not load your projects" detail={query.error instanceof Error ? query.error.message : "Check your internet."} />
          <Button title="Try again" variant="secondary" size="md" loading={query.isFetching} onPress={() => void query.refetch()} />
        </View>
      ) : null}
      {query.isLoading ? <LoadingCards label="Loading your projects…" count={3} /> : null}
      {total > 8 ? (
        <TextField value={search} onChangeText={setSearch} placeholder="Search project or client" accessibilityLabel="Search project or client" containerStyle={{ marginBottom: space.lg }} />
      ) : null}
      {query.data && !total ? (
        <EmptyState icon={<HardHat size={icon.empty} color={colors.textMuted} />} title="No projects yet" message="When the office adds you to a project team, it shows here." />
      ) : null}
      {total > 0 && !open.length && !finished.length ? <Text style={{ color: colors.textMuted, ...type.body }}>No project matches that search.</Text> : null}
      <View style={{ gap: layout.stack }}>{open.map(card)}</View>
      {finished.length ? (
        <View style={{ marginTop: open.length ? layout.section : 0, gap: layout.stack }}>
          <Button
            title={showFinished ? "Hide finished projects" : `Show ${finished.length} finished`}
            variant="ghost"
            size="md"
            onPress={() => setShowFinished((v) => !v)}
          />
          {showFinished ? finished.map(card) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}
