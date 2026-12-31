import { useState } from "react";
import { Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { Badge, ErrorNote, Fact, FieldLabel, FormCard, PhotoField, ProjectPage, ShowMore, useMyId, useSend } from "@/components/projects/kit";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { TextField } from "@/components/ui/TextField";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { colors, layout, space, type } from "@/constants/theme";
import { claimLabel, dayText, isWorking, money, readNumber } from "@/lib/projectText";
import { pktServerTodayKey } from "@/lib/pktTime";
import { uploadPhotos } from "@/services/projectPhotos";
import { projectAction } from "@/services/projectsService";
import type { ClaimDay } from "@/types/projects";

function ClaimForm({ projectId, first }: { projectId: string; first: boolean }) {
  const { send, busy, error } = useSend(projectId);
  const [open, setOpen] = useState(first);
  const [what, setWhat] = useState("");
  const [amount, setAmount] = useState("");
  const [photo, setPhoto] = useState<string[]>([]);
  const [why, setWhy] = useState("");
  const n = readNumber(amount, 2);
  const over = error?.code === "OVERRUN_WARNING";
  if (!open) return <Button title="Add another receipt" variant="secondary" style={{ marginBottom: layout.stack }} onPress={() => setOpen(true)} />;
  return (
    <FormCard title="Add a receipt" onClose={first ? undefined : () => setOpen(false)}>
      <PhotoField label="Photo of the receipt" uris={photo} onChange={setPhoto} />
      <FieldLabel>What did you pay for?</FieldLabel>
      <TextField value={what} onChangeText={setWhat} accessibilityLabel="What did you pay for?" />
      <FieldLabel>How much? (PKR)</FieldLabel>
      <TextField value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="How much, in rupees" error={amount.trim() && n === null ? "Write a number" : null} />
      {over ? (
        <View style={{ marginTop: space.lg }}>
          <InlineBanner tone="warn" title="This is more than planned" detail="You can still save it. Write why it was needed." />
          <TextField label="Why was it needed?" value={why} onChangeText={setWhy} multiline />
        </View>
      ) : (
        <ErrorNote error={error} />
      )}
      <Button
        title={over ? "Save anyway" : "Save"}
        style={{ marginTop: space.xl }}
        disabled={!photo.length || !what.trim() || n === null || (over && !why.trim())}
        loading={busy === "add"}
        onPress={() =>
          void send(
            "add",
            async () => {
              const [ref] = await uploadPhotos(photo);
              return projectAction(projectId, "expense_claim", { date: pktServerTodayKey(), title: what.trim(), amount: n, receiptUrl: ref, ...(over ? { acknowledgeOverrun: true, overrunReason: why.trim() } : {}) });
            },
            "Saved. Send it to accounts when ready"
          ).then((ok) => {
            if (!ok) return;
            setWhat("");
            setAmount("");
            setPhoto([]);
            setOpen(false);
          })
        }
      />
    </FormCard>
  );
}

function OpenClaim({ projectId, day }: { projectId: string; day: ClaimDay }) {
  const { send, busy, error } = useSend(projectId);
  return (
    <Card entranceDelay={false} style={{ marginBottom: layout.stack }}>
      <Badge label={claimLabel(day.status)} />
      <View style={{ marginTop: space.sm }}>
        {day.entries.map((e) => <Fact key={e.id} label={e.title} value={money(e.amount)} />)}
        <Fact label="Total" value={money(day.spent)} strong />
      </View>
      <ErrorNote error={error} />
      <Button title="Send to accounts" style={{ marginTop: space.lg }} loading={busy === "send"} onPress={() => void send("send", () => projectAction(projectId, "expense_claim_submit"), "Sent to accounts")} />
    </Card>
  );
}

function ExpensesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const myId = useMyId();
  return (
    <ProjectPage projectId={id!} intro="Used your own money for this project? Add the receipt and accounts will pay you back.">
      {(d) => {
        const mine = d.petty.days.filter((x) => x.mode === "own_pocket" && x.supervisorId === myId);
        const open = mine.filter((x) => ["open", "closed"].includes(x.status) && x.entries.length);
        const sent = mine.filter((x) => !["open", "closed"].includes(x.status));
        return (
          <View>
            {open.map((x) => <OpenClaim key={x.id} projectId={id!} day={x} />)}
            {isWorking(d.project) ? <ClaimForm key={open.length ? "more" : "first"} first={!open.length} projectId={id!} /> : <InlineBanner title="Not open now" detail="You can add receipts only while the work is going on." />}
            {sent.length ? <SectionHeader title="Before" /> : null}
            <ShowMore
              items={sent}
              render={(x) => (
                <Card key={x.id} entranceDelay={false}>
                  <Badge label={claimLabel(x.status)} />
                  <Text style={{ color: colors.text, marginTop: space.md, ...type.heading }}>{money(x.spent)}</Text>
                  <Text style={{ color: colors.textDim, ...type.bodySmall }}>{x.entries.map((e) => e.title).join(", ")} · {dayText(x.date)}</Text>
                </Card>
              )}
            />
          </View>
        );
      }}
    </ProjectPage>
  );
}

export default withErrorBoundary(ExpensesScreen, "your expenses");
