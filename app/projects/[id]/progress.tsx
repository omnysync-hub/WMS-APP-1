import { useState } from "react";
import { Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { Badge, ErrorNote, FieldLabel, FormCard, PhotoField, ProjectPage, ShowMore, Tick, useSend } from "@/components/projects/kit";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { TextField } from "@/components/ui/TextField";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { colors, layout, space, type } from "@/constants/theme";
import { dayText, isWorking, lineLeft, qty, readNumber, wirLabel } from "@/lib/projectText";
import { pktServerTodayKey } from "@/lib/pktTime";
import { uploadPhotos } from "@/services/projectPhotos";
import { projectAction } from "@/services/projectsService";
import type { BoqLine, ProjectDetail } from "@/types/projects";

const FIRST_LINES = 6;

function ProgressForm({ projectId, detail }: { projectId: string; detail: ProjectDetail }) {
  const supervisor = detail.project.roleInProject === "supervisor";
  const { send, busy, error } = useSend(projectId);
  const [work, setWork] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<string[]>([]);
  const [problems, setProblems] = useState("");
  const [hidden, setHidden] = useState(false);
  const [allLines, setAllLines] = useState(false);

  const lines = detail.project.boqItems.filter((l) => lineLeft(l) > 0);
  // Lines from my own tasks come first: that is what the site is working on.
  const mine = new Set(detail.tasks.flatMap((t) => t.boqLines.map((l) => l.boqItemId)));
  const ordered = [...lines].sort((a, b) => Number(mine.has(b.id)) - Number(mine.has(a.id)));
  const shown = allLines ? ordered : ordered.slice(0, FIRST_LINES);

  const wrong = (l: BoqLine): string | null => {
    const text = (amounts[l.id] ?? "").trim();
    if (!text) return null;
    const n = readNumber(text);
    if (n === null) return "Write a number";
    if (n > lineLeft(l)) return `Only ${qty(lineLeft(l), l.unit)} left`;
    if (hidden && n >= lineLeft(l)) return "Leave a little until it is checked";
    return null;
  };
  const filled = lines.filter((l) => (amounts[l.id] ?? "").trim());
  const canSend =
    (!!work.trim() || (!supervisor && photos.length > 0)) &&
    !filled.some(wrong) &&
    (!hidden || (photos.length > 0 && filled.length > 0));

  const submit = async () => {
    const ok = await send(
      "progress",
      async () => {
        const refs = await uploadPhotos(photos);
        const base = {
          date: pktServerTodayKey(),
          workDone: work.trim(),
          problems: problems.trim() || undefined,
          photos: refs,
        };
        if (!supervisor) return projectAction(projectId, "work_update", base);
        return projectAction(projectId, "daily_progress", {
          ...base,
          boqQuantities: filled.map((l) => ({ boqItemId: l.id, qtyDone: readNumber(amounts[l.id]) })),
          ...(hidden ? { requestWir: true, boqItemId: filled[0].id } : {}),
        });
      },
      "Today's work sent"
    );
    if (ok) {
      setWork("");
      setAmounts({});
      setPhotos([]);
      setProblems("");
      setHidden(false);
    }
  };

  return (
    <FormCard title="Today's work">
      <FieldLabel>What was done today?</FieldLabel>
      <TextField value={work} onChangeText={setWork} multiline accessibilityLabel="What was done today?" placeholder="Example: fixed pipes on 2nd floor" style={{ minHeight: 90, textAlignVertical: "top" }} />

      {supervisor && lines.length ? (
        <View>
          <FieldLabel optional>How much was done today?</FieldLabel>
          <View style={{ gap: space.md }}>
            {shown.map((l) => (
              <View key={l.id} style={{ flexDirection: "row", alignItems: "flex-start", gap: space.md }}>
                <View style={{ flex: 1, minWidth: 0, paddingTop: space.xs }}>
                  <Text style={{ color: colors.text, ...type.body }}>{l.description}</Text>
                  <Text style={{ color: colors.textDim, ...type.bodySmall }}>{qty(lineLeft(l), l.unit)} left</Text>
                </View>
                <TextField
                  containerStyle={{ width: 116 }}
                  value={amounts[l.id] ?? ""}
                  onChangeText={(v) => setAmounts((s) => ({ ...s, [l.id]: v }))}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  accessibilityLabel={`${l.description} done today, in ${l.unit || "units"}`}
                  error={wrong(l)}
                />
              </View>
            ))}
          </View>
          {!allLines && ordered.length > FIRST_LINES ? (
            <Button title={`Show ${ordered.length - FIRST_LINES} more items`} variant="ghost" size="md" onPress={() => setAllLines(true)} />
          ) : null}
        </View>
      ) : null}

      <PhotoField label="Photos of the work" uris={photos} onChange={setPhotos} max={6} optional={!hidden} />

      <FieldLabel optional>Any problem?</FieldLabel>
      <TextField value={problems} onChangeText={setProblems} multiline accessibilityLabel="Any problem?" />

      {supervisor ? (
        <Tick
          label="This work will be covered up"
          detail="Pipes in walls, above ceilings. The manager checks it before you close it."
          value={hidden}
          onChange={setHidden}
        />
      ) : null}
      {hidden && (!photos.length || !filled.length) ? (
        <Text style={{ color: colors.warning, marginTop: space.sm, ...type.bodySmall }}>Add a photo and how much was done, so it can be checked.</Text>
      ) : null}

      <ErrorNote error={error} />
      <Button title="Send today's work" style={{ marginTop: space.xl }} disabled={!canSend} loading={busy === "progress"} onPress={() => void submit()} />
    </FormCard>
  );
}

function ProgressScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ProjectPage projectId={id!}>
      {(d) => (
        <View>
          {isWorking(d.project) ? (
            <ProgressForm projectId={id!} detail={d} />
          ) : (
            <InlineBanner title="Not open now" detail="You can send daily work only while the work is going on." />
          )}
          {d.dailyProgress.length ? <SectionHeader title="Sent before" /> : null}
          <ShowMore
            items={d.dailyProgress}
            render={(r) => {
              const wir = wirLabel(r.wirStatus);
              return (
                <Card key={r.id} entranceDelay={false}>
                  <Text style={{ color: colors.textDim, ...type.bodySmall }}>{dayText(r.date)} · {r.postedBy}</Text>
                  <Text style={{ color: colors.text, marginTop: space.xs, ...type.body }}>{r.workDone}</Text>
                  {(r.boqQuantities ?? []).map((q) => (
                    <Text key={q.boqItemId} style={{ color: colors.textMuted, marginTop: space.xs, ...type.bodySmall }}>{q.description}: {qty(q.qtyDone, q.unit)}</Text>
                  ))}
                  {r.problems ? <Text style={{ color: colors.warning, marginTop: space.xs, ...type.bodySmall }}>Problem: {r.problems}</Text> : null}
                  {r.photoCount ? <Text style={{ color: colors.textDim, marginTop: space.xs, ...type.bodySmall }}>{r.photoCount} photo{r.photoCount === 1 ? "" : "s"}</Text> : null}
                  {wir ? <View style={{ marginTop: layout.stack }}><Badge label={wir} /></View> : null}
                </Card>
              );
            }}
          />
        </View>
      )}
    </ProjectPage>
  );
}

export default withErrorBoundary(ProgressScreen, "today's work");
