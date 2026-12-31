import { useState } from "react";
import { Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { Wrench } from "lucide-react-native";
import { Badge, ErrorNote, FieldLabel, FormCard, PickOne, ProjectPage, ShowMore, useMyId, useSend } from "@/components/projects/kit";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { TextField } from "@/components/ui/TextField";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { colors, icon, layout, space, type } from "@/constants/theme";
import { custodyLabel, dayText, isWorking, toolRequestLabel } from "@/lib/projectText";
import { projectAction } from "@/services/projectsService";
import type { CustodyRow, ProjectDetail } from "@/types/projects";

function ToolCard({ projectId, tool }: { projectId: string; tool: CustodyRow }) {
  const { send, busy, error } = useSend(projectId);
  const [note, setNote] = useState<string | null>(null);
  return (
    <Card entranceDelay={false}>
      <Badge label={custodyLabel(tool.status)} />
      <Text style={{ color: colors.text, marginTop: space.md, ...type.heading }}>{tool.assetName}</Text>
      {tool.assetTag ? <Text style={{ color: colors.textDim, ...type.bodySmall }}>{tool.assetTag}</Text> : null}
      <View style={{ marginTop: tool.status === "return_requested" ? 0 : space.lg, gap: space.md }}>
        {tool.status === "issued" ? (
          <Button title="Yes, I have it" loading={busy === "ack"} onPress={() => void send("ack", () => projectAction(projectId, "asset_acknowledge", { custodyId: tool.id }), "Confirmed")} />
        ) : null}
        {tool.status === "acknowledged" && note === null ? <Button title="Give it back" variant="secondary" size="md" onPress={() => setNote("")} /> : null}
        {note !== null && tool.status === "acknowledged" ? (
          <View style={{ gap: space.md }}>
            <TextField label="What condition is it in?" value={note} onChangeText={setNote} placeholder="Example: working fine" />
            <Button title="Give back to store" disabled={!note.trim()} loading={busy === "back"} onPress={() => void send("back", () => projectAction(projectId, "asset_return", { custodyId: tool.id, conditionNotes: note.trim() }), "The store will confirm it").then((ok) => { if (ok) setNote(null); })} />
            <Button title="Cancel" variant="ghost" size="md" onPress={() => setNote(null)} />
          </View>
        ) : null}
      </View>
      <ErrorNote error={error} />
    </Card>
  );
}

const OTHER = "other";

function AskTool({ projectId, detail, onClose }: { projectId: string; detail: ProjectDetail; onClose: () => void }) {
  const { send, busy, error } = useSend(projectId);
  const [pick, setPick] = useState<string | null>(detail.availableAssets.length ? null : OTHER);
  const [name, setName] = useState("");
  const [why, setWhy] = useState("");
  const items = [
    ...detail.availableAssets.map((a) => ({ id: a.id, title: a.name, detail: a.tag })),
    { id: OTHER, title: "Something else", detail: "Not in the list" },
  ];
  return (
    <FormCard title="Ask for a tool" onClose={onClose}>
      <FieldLabel>Which tool?</FieldLabel>
      {detail.availableAssets.length ? <PickOne items={items} value={pick} onChange={setPick} searchLabel="Search tools" /> : null}
      {pick === OTHER ? <TextField containerStyle={{ marginTop: space.md }} value={name} onChangeText={setName} placeholder="Name of the tool" accessibilityLabel="Name of the tool" /> : null}
      <FieldLabel optional>What is it for?</FieldLabel>
      <TextField value={why} onChangeText={setWhy} accessibilityLabel="What is it for?" />
      <ErrorNote error={error} />
      <Button
        title="Send request"
        style={{ marginTop: space.xl }}
        disabled={!pick || (pick === OTHER && !name.trim())}
        loading={busy === "ask"}
        onPress={() =>
          void send(
            "ask",
            () => projectAction(projectId, "asset_request", { ...(pick === OTHER ? { assetName: name.trim() } : { assetId: pick }), qty: 1, purpose: why.trim() || undefined }),
            "Sent to the assistant manager"
          ).then((ok) => { if (ok) onClose(); })
        }
      />
    </FormCard>
  );
}

function ToolsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const myId = useMyId();
  const [asking, setAsking] = useState(false);
  return (
    <ProjectPage projectId={id!}>
      {(d) => {
        const canAsk = d.project.roleInProject === "supervisor" && isWorking(d.project);
        const mine = d.assetCustody.filter((c) => c.issuedToId === myId && c.status !== "returned");
        // "Given" ones already show above as tools; finished asks are noise.
        const asks = d.assetRequests.filter((r) => r.requestedById === myId && r.status !== "issued");
        return (
          <View>
            {asking && canAsk ? (
              <AskTool projectId={id!} detail={d} onClose={() => setAsking(false)} />
            ) : canAsk ? (
              <Button title="Ask for a tool" style={{ marginBottom: layout.section }} onPress={() => setAsking(true)} />
            ) : null}
            {mine.length ? <SectionHeader first title="With you" /> : null}
            <View style={{ gap: layout.stack }}>{mine.map((t) => <ToolCard key={t.id} projectId={id!} tool={t} />)}</View>
            {asks.length ? <SectionHeader first={!mine.length} title="You asked for" /> : null}
            <ShowMore
              items={asks}
              render={(r) => (
                <Card key={r.id} entranceDelay={false}>
                  <Badge label={toolRequestLabel(r.status)} />
                  <Text style={{ color: colors.text, marginTop: space.md, ...type.heading }}>{r.assetName}</Text>
                  <Text style={{ color: colors.textDim, ...type.bodySmall }}>{dayText(r.createdAt)}</Text>
                  {r.decisionNote ? <Text style={{ color: colors.warning, marginTop: space.sm, ...type.bodySmall }}>{r.decisionNote}</Text> : null}
                </Card>
              )}
            />
            {!mine.length && !asks.length && !asking ? <EmptyState icon={<Wrench size={icon.empty} color={colors.textMuted} />} title="No tools with you" message={canAsk ? "Ask for a tool and the store will give it to you." : "Tools given to you show here."} /> : null}
          </View>
        );
      }}
    </ProjectPage>
  );
}

export default withErrorBoundary(ToolsScreen, "tools");
