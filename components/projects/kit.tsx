import { useCallback, useRef, useState, type ReactNode } from "react";
import { Image, RefreshControl, ScrollView, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Camera, CheckCircle2, ChevronRight, Circle, ImageIcon, X } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { PressableScale } from "@/components/ui/PressableScale";
import { LoadingCards } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextField } from "@/components/ui/TextField";
import { colors, icon, layout, radius, space, tapMin, type } from "@/constants/theme";
import { haptic } from "@/lib/haptics";
import type { Label } from "@/lib/projectText";
import { pickPhotos } from "@/services/projectPhotos";
import { fetchProject, ProjectActionError } from "@/services/projectsService";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";
import type { ProjectDetail } from "@/types/projects";

export function useProject(projectId: string) {
  const query = useQuery({
    queryKey: ["project", projectId],
    enabled: !!projectId,
    queryFn: ({ signal }) => fetchProject(projectId, signal),
  });
  const { refetch } = query;
  const first = useRef(true);
  // Office staff approve things while the phone is in a pocket: look again on return.
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      void refetch();
    }, [refetch])
  );
  return query;
}

export const useMyId = () => useAuthStore((s) => s.employee?.id);

/**
 * One send at a time per form. Success: short message + fresh data.
 * Failure: the ERP's sentence stays on the form, and nothing typed is lost.
 */
export function useSend(projectId: string) {
  const qc = useQueryClient();
  const busyRef = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<ProjectActionError | null>(null);

  const send = useCallback(
    async (name: string, work: () => Promise<unknown>, done: string): Promise<boolean> => {
      if (busyRef.current) return false;
      busyRef.current = true;
      setBusy(name);
      setError(null);
      try {
        await work();
        void haptic.success();
        toast(done, "success");
        return true;
      } catch (e) {
        void haptic.error();
        setError(e instanceof ProjectActionError ? e : new ProjectActionError(e instanceof Error ? e.message : "Something went wrong. Try again."));
        return false;
      } finally {
        busyRef.current = false;
        setBusy(null);
        void qc.invalidateQueries({ queryKey: ["project", projectId] });
        void qc.invalidateQueries({ queryKey: ["projects"] });
        void qc.invalidateQueries({ queryKey: ["petty", projectId] });
      }
    },
    [projectId, qc]
  );
  return { send, busy, error, clearError: useCallback(() => setError(null), []) };
}

/** Scroll page for one project part: loading, failure and pull-to-refresh handled once. */
export function ProjectPage({
  projectId,
  intro,
  children,
}: {
  projectId: string;
  intro?: string;
  children: (detail: ProjectDetail) => ReactNode;
}) {
  const query = useProject(projectId);
  const insets = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{
        padding: layout.screen,
        paddingBottom: layout.screenBottom + insets.bottom,
      }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          tintColor={colors.focus}
          onRefresh={() => {
            setPulling(true);
            void query.refetch().finally(() => setPulling(false));
          }}
        />
      }
    >
      {intro ? (
        <Text style={{ color: colors.textMuted, marginBottom: space.lg, ...type.subtitle }}>{intro}</Text>
      ) : null}
      {query.isError ? (
        <View style={{ marginBottom: space.md }}>
          <InlineBanner
            tone="error"
            title={query.data ? "Could not refresh" : "Could not open this project"}
            detail={query.error instanceof Error ? query.error.message : "Check your internet."}
          />
          <Button title="Try again" variant="secondary" size="md" loading={query.isFetching} onPress={() => void query.refetch()} />
        </View>
      ) : null}
      {query.data ? children(query.data) : query.isLoading ? <LoadingCards label="Opening…" count={3} /> : null}
    </ScrollView>
  );
}

export function Badge({ label }: { label: Label }) {
  return <StatusBadge label={label.text} tone={label.tone} />;
}

export function ErrorNote({ error }: { error: ProjectActionError | null }) {
  if (!error) return null;
  return (
    <View style={{ marginTop: space.md }}>
      <InlineBanner tone="error" title="Not saved" detail={error.message} />
    </View>
  );
}

/** A big menu row: icon, plain name, one status line. */
export function MenuRow({
  icon: rowIcon,
  title,
  detail,
  alert,
  onPress,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  /** Something here waits for this person. */
  alert?: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${detail}${alert ? ". Needs you" : ""}`}
      style={({ pressed }) => ({
        minHeight: 68,
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        paddingHorizontal: layout.rowPadding,
        paddingVertical: space.md,
        backgroundColor: pressed ? colors.surfacePressed : "transparent",
      })}
    >
      <View
        style={{
          width: 42,
          height: 42,
          borderRadius: radius.md,
          backgroundColor: colors.primarySoft,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {rowIcon}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: colors.text, ...type.heading }}>{title}</Text>
        <Text style={{ color: alert ? colors.warning : colors.textMuted, ...type.bodySmall }}>{detail}</Text>
      </View>
      <ChevronRight size={icon.row} color={colors.textDim} />
    </PressableScale>
  );
}

export function MenuGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ marginTop: layout.section }}>
      <Text accessibilityRole="header" style={{ color: colors.textMuted, marginBottom: space.sm, ...type.label }}>
        {title}
      </Text>
      <Card entranceDelay={false} style={{ padding: 0, overflow: "hidden" }}>
        {children}
      </Card>
    </View>
  );
}

export const RowLine = () => (
  <View style={{ height: 1, backgroundColor: colors.divider, marginLeft: layout.rowPadding + 42 + space.md }} />
);

/** Label on the left, value on the right. */
export function Fact({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md, marginTop: space.sm }}>
      <Text style={{ color: colors.textMuted, ...type.body }}>{label}</Text>
      <Text
        style={{
          color: colors.text,
          textAlign: "right",
          flexShrink: 1,
          fontVariant: ["tabular-nums"],
          ...(strong ? type.heading : type.body),
        }}
      >
        {value}
      </Text>
    </View>
  );
}

export const FieldLabel = ({ children, optional }: { children: string; optional?: boolean }) => (
  <Text style={{ color: colors.text, marginTop: space.lg, marginBottom: space.sm, ...type.label }}>
    {children}
    {optional ? <Text style={{ color: colors.textDim }}> (if any)</Text> : null}
  </Text>
);

export function PhotoField({
  label,
  uris,
  onChange,
  max = 1,
  optional,
}: {
  label: string;
  uris: string[];
  onChange: (next: string[]) => void;
  max?: number;
  optional?: boolean;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const add = async (from: "camera" | "gallery") => {
    setProblem(null);
    try {
      const picked = await pickPhotos(from, max - uris.length);
      if (picked.length) onChange([...uris, ...picked].slice(0, max));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The photo could not be added.");
    }
  };
  return (
    <View>
      <FieldLabel optional={optional}>{label}</FieldLabel>
      {uris.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md, marginBottom: space.md }}>
          {uris.map((uri, i) => (
            <View key={uri}>
              <Image source={{ uri }} accessibilityLabel={`Photo ${i + 1}`} style={{ width: 88, height: 88, borderRadius: radius.md, backgroundColor: colors.surfaceElevated }} />
              <PressableScale
                accessibilityLabel={`Remove photo ${i + 1}`}
                hitSlop={10}
                onPress={() => onChange(uris.filter((u) => u !== uri))}
                style={{ position: "absolute", top: -10, right: -10, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" }}
              >
                <X size={icon.inline} color={colors.text} />
              </PressableScale>
            </View>
          ))}
        </View>
      ) : null}
      {uris.length < max ? (
        <View style={{ flexDirection: "row", gap: space.md }}>
          <Button style={{ flex: 1 }} size="md" variant="secondary" title="Camera" icon={<Camera size={icon.control} color={colors.text} />} onPress={() => void add("camera")} />
          <Button style={{ flex: 1 }} size="md" variant="secondary" title="Gallery" icon={<ImageIcon size={icon.control} color={colors.text} />} onPress={() => void add("gallery")} />
        </View>
      ) : null}
      {problem ? (
        <Text accessibilityLiveRegion="polite" style={{ color: colors.danger, marginTop: space.sm, ...type.bodySmall }}>
          {problem}
        </Text>
      ) : null}
    </View>
  );
}

export type PickItem = { id: string; title: string; detail?: string };

/** Choose one from a list. A search box appears only when the list is long. */
export function PickOne({
  items,
  value,
  onChange,
  searchLabel = "Search",
}: {
  items: PickItem[];
  value: string | null;
  onChange: (id: string | null) => void;
  searchLabel?: string;
}) {
  const [search, setSearch] = useState("");
  const chosen = items.find((i) => i.id === value);
  if (chosen) {
    return (
      <PressableScale
        accessibilityLabel={`${chosen.title}, chosen. Tap to change`}
        onPress={() => onChange(null)}
        style={[pickRow, { borderColor: colors.focus, backgroundColor: colors.primarySoft }]}
      >
        <CheckCircle2 size={icon.row} color={colors.focus} />
        <PickText item={chosen} />
        <Text style={{ color: colors.focus, ...type.label }}>Change</Text>
      </PressableScale>
    );
  }
  const q = search.trim().toLowerCase();
  const found = q ? items.filter((i) => `${i.title} ${i.detail ?? ""}`.toLowerCase().includes(q)) : items;
  return (
    <View style={{ gap: space.sm }}>
      {items.length > 6 ? <TextField value={search} onChangeText={setSearch} placeholder={searchLabel} accessibilityLabel={searchLabel} /> : null}
      {found.slice(0, 6).map((item) => (
        <PressableScale key={item.id} accessibilityLabel={item.title} onPress={() => onChange(item.id)} style={pickRow}>
          <Circle size={icon.row} color={colors.textDim} />
          <PickText item={item} />
        </PressableScale>
      ))}
      {found.length > 6 ? (
        <Text style={{ color: colors.textDim, ...type.bodySmall }}>{found.length - 6} more. Search to find them.</Text>
      ) : null}
      {!found.length ? <Text style={{ color: colors.textDim, ...type.bodySmall }}>Nothing found.</Text> : null}
    </View>
  );
}

const PickText = ({ item }: { item: PickItem }) => (
  <View style={{ flex: 1, minWidth: 0 }}>
    <Text style={{ color: colors.text, ...type.body }}>{item.title}</Text>
    {item.detail ? <Text style={{ color: colors.textMuted, ...type.bodySmall }}>{item.detail}</Text> : null}
  </View>
);

const pickRow = {
  minHeight: tapMin + 6,
  flexDirection: "row" as const,
  alignItems: "center" as const,
  gap: space.md,
  paddingHorizontal: space.lg,
  paddingVertical: space.md,
  borderRadius: radius.md,
  borderWidth: 1,
  borderColor: colors.border,
  backgroundColor: colors.input,
};

/** On/off question with its meaning written under it. */
export function Tick({ label, detail, value, onChange }: { label: string; detail?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <PressableScale
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={[pickRow, { marginTop: space.lg }, value ? { borderColor: colors.focus, backgroundColor: colors.primarySoft } : null]}
    >
      {value ? <CheckCircle2 size={icon.row} color={colors.focus} /> : <Circle size={icon.row} color={colors.textDim} />}
      <PickText item={{ id: "", title: label, detail }} />
    </PressableScale>
  );
}

/** Two taps for things that cannot be taken back; the second says what will happen. */
export function ConfirmButton({
  title,
  question,
  yes,
  loading,
  onConfirm,
  variant = "primary",
  size = "lg",
}: {
  title: string;
  question: string;
  yes: string;
  loading?: boolean;
  onConfirm: () => void;
  variant?: "primary" | "secondary";
  size?: "md" | "lg";
}) {
  const [asking, setAsking] = useState(false);
  if (!asking && !loading) return <Button title={title} variant={variant} size={size} onPress={() => setAsking(true)} />;
  return (
    <View style={{ gap: space.md }}>
      <Text accessibilityLiveRegion="polite" style={{ color: colors.text, ...type.body }}>
        {question}
      </Text>
      <Button title={yes} loading={loading} onPress={() => { setAsking(false); onConfirm(); }} />
      <Button title="No, go back" variant="ghost" size="md" disabled={loading} onPress={() => setAsking(false)} />
    </View>
  );
}

/** A form that opens in place, so the list behind it is never lost. */
export function FormCard({ title, onClose, children }: { title: string; onClose?: () => void; children: ReactNode }) {
  return (
    <Card entranceDelay={false} style={{ marginBottom: layout.stack }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <Text accessibilityRole="header" style={{ color: colors.text, flex: 1, ...type.title }}>
          {title}
        </Text>
        {onClose ? (
          <PressableScale accessibilityLabel={`Close ${title}`} onPress={onClose} style={{ width: tapMin, height: tapMin, alignItems: "center", justifyContent: "center", marginRight: -space.md }}>
            <X size={icon.row} color={colors.textMuted} />
          </PressableScale>
        ) : null}
      </View>
      {children}
    </Card>
  );
}

/** Long histories start short. */
export function ShowMore<T>({ items, first = 5, render }: { items: T[]; first?: number; render: (item: T, index: number) => ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <View style={{ gap: layout.stack }}>
      {(all ? items : items.slice(0, first)).map(render)}
      {!all && items.length > first ? (
        <Button title={`Show ${items.length - first} older`} variant="ghost" size="md" onPress={() => setAll(true)} />
      ) : null}
    </View>
  );
}
