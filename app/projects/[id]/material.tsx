import { useState } from "react";
import { Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { Package } from "lucide-react-native";
import { Badge, ErrorNote, Fact, FieldLabel, FormCard, PhotoField, PickOne, ProjectPage, ShowMore, useSend } from "@/components/projects/kit";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { TextField } from "@/components/ui/TextField";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { colors, icon, layout, space, type } from "@/constants/theme";
import { dayText, isWorking, materialLabel, qty, readNumber } from "@/lib/projectText";
import { pktServerTodayKey } from "@/lib/pktTime";
import { newIdempotencyKey } from "@/services/jobsService";
import { uploadPhotos } from "@/services/projectPhotos";
import { projectAction } from "@/services/projectsService";
import type { BoqLine, MaterialRow } from "@/types/projects";

function AskForm({ projectId, lines, onClose }: { projectId: string; lines: BoqLine[]; onClose: () => void }) {
  const { send, busy, error, clearError } = useSend(projectId);
  const [line, setLine] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [why, setWhy] = useState("");
  const chosen = lines.find((l) => l.id === line);
  const n = readNumber(amount);
  // The ERP says when it is more than planned; sending again needs a reason.
  const over = !!error && error.code === "OVERRUN_WARNING";

  const submit = async () => {
    const ok = await send(
      "ask",
      () =>
        projectAction(projectId, "material_request", {
          title: name.trim() || chosen!.description,
          qty: n,
          boqItemId: line,
          ...(over ? { acknowledgeOverrun: true, overrunReason: why.trim() } : {}),
        }),
      "Sent to the assistant manager"
    );
    if (ok) onClose();
  };

  return (
    <FormCard title="Ask for material" onClose={onClose}>
      <FieldLabel>Which work is it for?</FieldLabel>
      <PickOne
        value={line}
        onChange={(v) => { setLine(v); setName(""); clearError(); }}
        searchLabel="Search work"
        items={lines.map((l) => ({ id: l.id, title: l.description, detail: `${qty(l.plannedQty, l.unit)} planned` }))}
      />
      {chosen ? (
        <View>
          <FieldLabel>What do you need?</FieldLabel>
          <TextField value={name} onChangeText={setName} placeholder={chosen.description} accessibilityLabel="What do you need?" />
          <FieldLabel>{`How much? (${chosen.unit || "units"})`}</FieldLabel>
          <TextField
            value={amount}
            onChangeText={(v) => { setAmount(v); clearError(); }}
            keyboardType="decimal-pad"
            accessibilityLabel="How much?"
            error={amount.trim() && n === null ? "Write a number" : null}
          />
        </View>
      ) : null}
      {over ? (
        <View style={{ marginTop: space.lg }}>
          <InlineBanner tone="warn" title="This is more than planned" detail="You can still ask. Write why, and the assistant manager will decide." />
          <TextField label="Why do you need more?" value={why} onChangeText={setWhy} multiline />
        </View>
      ) : (
        <ErrorNote error={error} />
      )}
      <Button
        title={over ? "Ask anyway" : "Send request"}
        style={{ marginTop: space.xl }}
        disabled={!chosen || n === null || (over && !why.trim())}
        loading={busy === "ask"}
        onPress={() => void submit()}
      />
    </FormCard>
  );
}

type Open = "note" | "used" | "client" | "back" | null;

function MaterialCard({ projectId, row, supervisor }: { projectId: string; row: MaterialRow; supervisor: boolean }) {
  const { send, busy, error, clearError } = useSend(projectId);
  const [open, setOpen] = useState<Open>(null);
  const [amount, setAmount] = useState("");
  const [waste, setWaste] = useState("");
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<string[]>([]);
  const [key, setKey] = useState("");
  const q = row.quantities;
  const waitingBack = (row.returnRows ?? []).filter((r) => r.status === "requested").reduce((s, r) => s + Number(r.qty), 0);
  const canSendBack = Math.max(0, Math.round((q.qtyOnSite - waitingBack) * 1000) / 1000);
  const arrived = q.qtyDelivered > 0 && !["installed", "returned"].includes(row.status);
  const canUse = q.qtyOnSite > 0;
  const canClient = arrived && !["approved"].includes(row.mirStatus ?? "") && !row.mirSignedUrl && q.qtyUsed > 0;

  const start = (what: Open, first = "") => {
    clearError();
    setOpen(what);
    setAmount(first);
    setWaste("");
    setText("");
    setPhoto([]);
    setKey(newIdempotencyKey(`site-${what}`));
  };
  const n = readNumber(amount);
  const w = waste.trim() ? readNumber(waste) : 0;
  const run = async (name: string, work: () => Promise<unknown>, done: string) => {
    if (await send(name, work, done)) setOpen(null);
  };

  return (
    <Card entranceDelay={false}>
      <Badge label={materialLabel(row)} />
      <Text style={{ color: colors.text, marginTop: space.md, ...type.heading }}>{row.title}</Text>
      <Text style={{ color: colors.textDim, ...type.bodySmall }}>Asked for {qty(q.qtyRequested, row.unit)} · {dayText(row.createdAt)}</Text>
      {row.status === "rejected" && row.decisionNote ? <Text style={{ color: colors.warning, marginTop: space.sm, ...type.bodySmall }}>{row.decisionNote}</Text> : null}
      {q.qtyDelivered > 0 ? (
        <View style={{ marginTop: space.sm }}>
          <Fact label="Received" value={qty(q.qtyDelivered, row.unit)} />
          <Fact label="Used" value={qty(q.qtyUsed, row.unit)} />
          {q.qtyReturned > 0 ? <Fact label="Sent back" value={qty(q.qtyReturned, row.unit)} /> : null}
          <Fact label="Left on site" value={qty(q.qtyOnSite, row.unit)} strong />
        </View>
      ) : null}
      {waitingBack > 0 ? <Text style={{ color: colors.textMuted, marginTop: space.sm, ...type.bodySmall }}>{qty(waitingBack, row.unit)} going back. The store will confirm.</Text> : null}
      {row.mirStatus === "pending" && row.mirSignedUrl ? <Text style={{ color: colors.textMuted, marginTop: space.sm, ...type.bodySmall }}>Client paper sent. The manager is checking it.</Text> : null}
      {row.mirStatus === "rejected" ? <Text style={{ color: colors.warning, marginTop: space.sm, ...type.bodySmall }}>The client refused this. Send it back to the store, or fix it and add a new signed paper.</Text> : null}

      {supervisor && open === null ? (
        <View style={{ marginTop: space.lg, gap: space.md }}>
          {q.qtyInTransit > 0 ? <Button title="I received it" onPress={() => start("note", String(q.qtyInTransit))} /> : null}
          {canUse ? <Button title="Used today" variant="secondary" size="md" onPress={() => start("used")} /> : null}
          {canClient ? <Button title="Client signed the paper" variant="secondary" size="md" onPress={() => start("client")} /> : null}
          {canSendBack > 0 ? <Button title="Send back to store" variant="ghost" size="md" onPress={() => start("back", String(canSendBack))} /> : null}
        </View>
      ) : null}

      {open === "note" ? (
        <View>
          <FieldLabel>{`How much did you receive? (${row.unit || "units"})`}</FieldLabel>
          <TextField value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="How much did you receive?" error={n === null ? "Write a number" : n > q.qtyInTransit ? `Only ${qty(q.qtyInTransit, row.unit)} was sent` : null} />
          <PhotoField label="Photo of the signed delivery note" uris={photo} onChange={setPhoto} />
          <FieldLabel>Who signed it?</FieldLabel>
          <TextField value={text} onChangeText={setText} accessibilityLabel="Who signed it?" />
          <FormButtons
            title="Save delivery"
            busy={busy === "note"}
            disabled={!photo.length || n === null || n > q.qtyInTransit || !text.trim()}
            onCancel={() => setOpen(null)}
            onSave={() => void run("note", async () => {
              const [ref] = await uploadPhotos(photo);
              return projectAction(projectId, "signed_dc", { requestId: row.id, signedDcUrl: ref, deliveredQty: n, signedByName: text.trim() });
            }, "Delivery saved")}
          />
        </View>
      ) : null}

      {open === "used" ? (
        <View>
          <FieldLabel>{`How much was used today? (${row.unit || "units"})`}</FieldLabel>
          <TextField value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="How much was used today?" error={amount.trim() && n === null ? "Write a number" : null} />
          <FieldLabel optional>Broken or wasted</FieldLabel>
          <TextField value={waste} onChangeText={setWaste} keyboardType="decimal-pad" accessibilityLabel="Broken or wasted" error={w === null ? "Write a number" : (n ?? 0) + w > q.qtyOnSite ? `Only ${qty(q.qtyOnSite, row.unit)} on site` : null} />
          <FormButtons
            title="Save"
            busy={busy === "used"}
            disabled={(n === null && !w) || w === null || (!!amount.trim() && n === null) || (n ?? 0) + w > q.qtyOnSite}
            onCancel={() => setOpen(null)}
            onSave={() => void run("used", () => projectAction(projectId, "material_usage", { requestId: row.id, qtyUsed: n ?? 0, wastageQty: w ?? 0, date: pktServerTodayKey(), idempotencyKey: key }), "Saved")}
          />
        </View>
      ) : null}

      {open === "client" ? (
        <View>
          <PhotoField label="Photo of the paper the client signed (MIR)" uris={photo} onChange={setPhoto} />
          <FormButtons
            title="Send to manager"
            busy={busy === "client"}
            disabled={!photo.length}
            onCancel={() => setOpen(null)}
            onSave={() => void run("client", async () => {
              const [ref] = await uploadPhotos(photo);
              return projectAction(projectId, "mir_submit", { requestId: row.id, mirSignedUrl: ref });
            }, "Sent to the manager")}
          />
        </View>
      ) : null}

      {open === "back" ? (
        <View>
          <FieldLabel>{`How much are you sending back? (${row.unit || "units"})`}</FieldLabel>
          <TextField value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="How much are you sending back?" error={n === null ? "Write a number" : n > canSendBack ? `Only ${qty(canSendBack, row.unit)} left` : null} />
          <FieldLabel>What condition is it in?</FieldLabel>
          <TextField value={text} onChangeText={setText} placeholder="Example: new, not opened" accessibilityLabel="What condition is it in?" />
          <PhotoField label="Photo" optional uris={photo} onChange={setPhoto} />
          <FormButtons
            title="Send back"
            busy={busy === "back"}
            disabled={n === null || n > canSendBack || !text.trim()}
            onCancel={() => setOpen(null)}
            onSave={() => void run("back", async () => {
              const [ref] = await uploadPhotos(photo);
              return projectAction(projectId, "material_return_request", { requestId: row.id, returnQty: n, returnNote: text.trim(), photoUrl: ref, idempotencyKey: key });
            }, "The store will confirm it")}
          />
        </View>
      ) : null}
      <ErrorNote error={error} />
    </Card>
  );
}

function FormButtons({ title, busy, disabled, onSave, onCancel }: { title: string; busy: boolean; disabled: boolean; onSave: () => void; onCancel: () => void }) {
  return (
    <View style={{ marginTop: space.xl, gap: space.md }}>
      <Button title={title} loading={busy} disabled={disabled} onPress={onSave} />
      <Button title="Cancel" variant="ghost" size="md" disabled={busy} onPress={onCancel} />
    </View>
  );
}

const needsMe = (m: MaterialRow) => (m.quantities.qtyInTransit > 0 || m.mirStatus === "rejected" ? 0 : ["installed", "returned", "rejected"].includes(m.status) ? 2 : 1);

function MaterialScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [asking, setAsking] = useState(false);
  return (
    <ProjectPage projectId={id!}>
      {(d) => {
        const supervisor = d.project.roleInProject === "supervisor";
        const canAsk = supervisor && isWorking(d.project);
        return (
          <View>
            {asking && canAsk ? (
              <AskForm projectId={id!} lines={d.project.boqItems} onClose={() => setAsking(false)} />
            ) : canAsk ? (
              <Button title="Ask for material" style={{ marginBottom: layout.section }} onPress={() => setAsking(true)} />
            ) : null}
            {d.materialRequests.length ? (
              <ShowMore first={8} items={[...d.materialRequests].sort((a, b) => needsMe(a) - needsMe(b))} render={(m) => <MaterialCard key={m.id} projectId={id!} row={m} supervisor={supervisor} />} />
            ) : !asking ? (
              <EmptyState icon={<Package size={icon.empty} color={colors.textMuted} />} title="No material yet" message={canAsk ? "Ask for what you need. The assistant manager approves it, then the store sends it." : "Material opens when the work starts."} />
            ) : null}
          </View>
        );
      }}
    </ProjectPage>
  );
}

export default withErrorBoundary(MaterialScreen, "material");
