import { useState } from "react";
import { Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Circle } from "lucide-react-native";
import { Badge, ConfirmButton, ErrorNote, FieldLabel, PhotoField, ProjectPage, useSend } from "@/components/projects/kit";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { colors, icon, layout, space, tapMin, type } from "@/constants/theme";
import { dayText, isWorking, percentDone, type Label } from "@/lib/projectText";
import { uploadPhotos } from "@/services/projectPhotos";
import { fetchPettySlips, projectAction } from "@/services/projectsService";
import type { ProjectDetail, SiteDocument } from "@/types/projects";

type Paper = { kind: string; subtype: string | null; title: string; signed?: boolean; office?: boolean };

/** Same papers the ERP asks for before the work can close. */
function papersFor(d: ProjectDetail): Paper[] {
  const need = d.project.papersNeeded ?? {};
  // Final (as-built) drawings are made by the office, only when there were drawings.
  const list = d.documents.some((x) => x.kind === "snag" && x.subtype === "snag_list");
  return [
    ...(need.tests !== false
      ? [
          { kind: "test_report", subtype: "pressure_vacuum_gas", title: "Pressure and gas test report" },
          { kind: "test_report", subtype: "tc", title: "Testing report (T&C)" },
        ]
      : []),
    ...(need.warranty !== false
      ? [
          { kind: "warranty", subtype: "warranty_cert", title: "Warranty papers with serial numbers" },
          { kind: "warranty", subtype: "om_manual", title: "Machine manuals" },
        ]
      : []),
    ...(need.snag !== false
      ? [
          { kind: "snag", subtype: "snag_list", title: "List of faults to fix" },
          ...(list ? [{ kind: "snag", subtype: "snag_closure", title: "Faults fixed, signed by client", signed: true }] : []),
        ]
      : []),
    ...(d.latestDrawings.length ? [{ kind: "as_built", subtype: null, title: "Final drawings", office: true }] : []),
  ];
}

function paperState(docs: SiteDocument[]): Label {
  if (docs.some((x) => x.status === "approved")) return { text: "OK", tone: "Approved" };
  if (docs.some((x) => x.status !== "rejected")) return { text: "Manager is checking it", tone: "Pending" };
  if (docs.length) return { text: "Not accepted, add again", tone: "Rejected" };
  return { text: "Not added yet", tone: "Pending" };
}

function PaperCard({ projectId, paper, docs }: { projectId: string; paper: Paper; docs: SiteDocument[] }) {
  const { send, busy, error } = useSend(projectId);
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState<string[]>([]);
  const [signer, setSigner] = useState("");
  const state: Label = paper.office && !docs.length ? { text: "The office adds this", tone: "Pending" } : paperState(docs);
  const canAdd = !paper.office && !docs.some((x) => x.status !== "rejected");
  return (
    <Card entranceDelay={false}>
      <Text style={{ color: colors.text, marginBottom: space.md, ...type.heading }}>{paper.title}</Text>
      <Badge label={state} />
      {canAdd && !open ? <Button title="Add photo of it" variant="secondary" size="md" accessibilityLabel={`Add ${paper.title}`} style={{ marginTop: space.lg }} onPress={() => setOpen(true)} /> : null}
      {canAdd && open ? (
        <View>
          <PhotoField label="Photo of the paper" uris={photo} onChange={setPhoto} />
          {paper.signed ? (
            <View>
              <FieldLabel>Who signed it for the client?</FieldLabel>
              <TextField value={signer} onChangeText={setSigner} accessibilityLabel="Who signed it for the client?" />
            </View>
          ) : null}
          <View style={{ marginTop: space.xl, gap: space.md }}>
            <Button
              title="Send to manager"
              disabled={!photo.length || (!!paper.signed && !signer.trim())}
              loading={busy === "paper"}
              onPress={() =>
                void send(
                  "paper",
                  async () => {
                    const [ref] = await uploadPhotos(photo);
                    return projectAction(projectId, "add_document", { kind: paper.kind, subtype: paper.subtype, title: paper.title, url: ref, ...(paper.signed ? { signedByName: signer.trim() } : {}) });
                  },
                  "Sent to the manager"
                ).then((ok) => { if (ok) { setOpen(false); setPhoto([]); } })
              }
            />
            <Button title="Cancel" variant="ghost" size="md" onPress={() => setOpen(false)} />
          </View>
        </View>
      ) : null}
      <ErrorNote error={error} />
    </Card>
  );
}

function FinishBody({ projectId, detail: d }: { projectId: string; detail: ProjectDetail }) {
  const router = useRouter();
  const { send, busy, error } = useSend(projectId);
  const [note, setNote] = useState("");
  const slips = useQuery({ queryKey: ["petty", projectId], queryFn: ({ signal }) => fetchPettySlips(projectId, signal) });

  if (d.project.completionReportedAt) {
    return <InlineBanner tone="success" title="The office has been told" detail={`Sent ${dayText(d.project.completionReportedAt).replace("Today", "today")}. The manager will get the client's signature.`} />;
  }
  if (!isWorking(d.project)) return <InlineBanner title="Not open now" detail="You can finish only a project where the work is going on." />;

  const steps: { ok: boolean; text: string; screen: string }[] = [
    { ok: percentDone(d.project) === 100, text: "All work is sent as done", screen: "progress" },
    { ok: d.tasks.every((t) => ["Completed", "Verified"].includes(t.status)), text: "All tasks are done", screen: "tasks" },
    {
      ok: d.materialRequests.every((m) => ["rejected", "returned"].includes(m.status) || (m.mirStatus === "approved" && m.quantities.qtyOnSite <= 0 && m.quantities.qtyInTransit <= 0)),
      text: "Material is signed by the client, leftovers sent back",
      screen: "material",
    },
    { ok: d.assetCustody.every((c) => c.status === "returned"), text: "All tools are given back", screen: "tools" },
    { ok: !!slips.data && slips.data.every((s) => ["cleared", "rejected", "cancelled"].includes(s.status)), text: "Petty cash is closed", screen: "petty" },
    { ok: d.petty.days.every((x) => ["cleared", "claim_paid"].includes(x.status)), text: "Own-money receipts are paid", screen: "expenses" },
  ];
  const papers = papersFor(d).map((paper) => ({
    paper,
    docs: d.documents.filter((x) => x.kind === paper.kind && (paper.subtype === null || x.subtype === paper.subtype) && x.hasFile),
  }));
  const papersLeft = papers.filter((p) => !p.docs.some((x) => x.status === "approved")).length;
  const left = steps.filter((s) => !s.ok).length + papersLeft;

  return (
    <View>
      <Card entranceDelay={false} style={{ paddingVertical: space.sm }}>
        {steps.map((s) => (
          <PressableScale
            key={s.screen}
            disabled={s.ok}
            accessibilityLabel={`${s.text}. ${s.ok ? "Done" : "Not done. Tap to open"}`}
            onPress={() => router.push(`/projects/${projectId}/${s.screen}` as never)}
            style={{ minHeight: tapMin + 6, flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm }}
          >
            {s.ok ? <CheckCircle2 size={icon.row} color={colors.success} /> : <Circle size={icon.row} color={colors.warning} />}
            <Text style={{ color: s.ok ? colors.textMuted : colors.text, flex: 1, ...type.body }}>{s.text}</Text>
            {s.ok ? null : <Text style={{ color: colors.focus, ...type.label }}>Open</Text>}
          </PressableScale>
        ))}
      </Card>

      {papers.length ? <SectionHeader title="Papers" subtitle="Take a photo of each one. The office can add them too." /> : null}
      <View style={{ gap: layout.stack }}>
        {papers.map((p) => <PaperCard key={`${p.paper.kind}-${p.paper.subtype}`} projectId={projectId} paper={p.paper} docs={p.docs} />)}
      </View>

      {error ? (
        <View style={{ marginTop: layout.stack }}>
          <InlineBanner tone="warn" title={error.missing.length ? "These are still missing" : "Not sent"} detail={error.missing.length ? error.missing.map((m) => `• ${m}`).join("\n") : error.message} />
        </View>
      ) : null}

      {left ? (
        <Text style={{ color: colors.textMuted, marginTop: space.lg, ...type.body }}>
          {left === 1 ? "One thing is" : `${left} things are`} not done yet. Finish {left === 1 ? "it" : "them"} first.
        </Text>
      ) : (
        <View>
          <FieldLabel optional>Anything the office should know?</FieldLabel>
          <TextField value={note} onChangeText={setNote} multiline accessibilityLabel="Anything the office should know?" />
          <View style={{ marginTop: space.xl }}>
            <ConfirmButton
              title="Tell office the work is finished"
              question="The manager will then get the client's signature."
              yes="Yes, it is finished"
              loading={busy === "finish"}
              onConfirm={() => void send("finish", () => projectAction(projectId, "completion_report", { note: note.trim() || undefined }), "The office has been told")}
            />
          </View>
        </View>
      )}
    </View>
  );
}

function FinishScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ProjectPage projectId={id!}>
      {(d) => (d.project.roleInProject === "supervisor" ? <FinishBody projectId={id!} detail={d} /> : <InlineBanner title="Only for the supervisor" detail="The supervisor tells the office when the work is finished." />)}
    </ProjectPage>
  );
}

export default withErrorBoundary(FinishScreen, "finishing the work");
