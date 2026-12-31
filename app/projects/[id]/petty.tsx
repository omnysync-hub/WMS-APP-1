import { useState } from "react";
import { Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Badge, ConfirmButton, ErrorNote, Fact, FieldLabel, FormCard, PhotoField, ProjectPage, ShowMore, useSend } from "@/components/projects/kit";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { LoadingCards } from "@/components/ui/Skeleton";
import { TextField } from "@/components/ui/TextField";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { colors, layout, space, type } from "@/constants/theme";
import { dayText, isWorking, money, pettyLabel, readNumber } from "@/lib/projectText";
import { pktServerTodayKey } from "@/lib/pktTime";
import { newIdempotencyKey } from "@/services/jobsService";
import { uploadPhotos } from "@/services/projectPhotos";
import { fetchPettyEntries, fetchPettySlips, pettyAction, projectAction } from "@/services/projectsService";
import type { PettySlip, ProjectDetail } from "@/types/projects";

const CLOSED = ["cleared", "rejected", "cancelled"];

function AskCash({ projectId }: { projectId: string }) {
  const { send, busy, error } = useSend(projectId);
  const [amount, setAmount] = useState("");
  const [why, setWhy] = useState("");
  const [key] = useState(() => newIdempotencyKey("petty-ask"));
  const n = readNumber(amount, 2);
  return (
    <FormCard title="Ask for cash">
      <FieldLabel>How much? (PKR)</FieldLabel>
      <TextField value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="How much, in rupees" error={amount.trim() && n === null ? "Write a number" : null} />
      <FieldLabel>What is it for?</FieldLabel>
      <TextField value={why} onChangeText={setWhy} placeholder="Example: screws and tape" accessibilityLabel="What is it for?" />
      <ErrorNote error={error} />
      <Button
        title="Send request"
        style={{ marginTop: space.xl }}
        disabled={n === null || !why.trim()}
        loading={busy === "ask"}
        onPress={() => void send("ask", () => projectAction(projectId, "petty_request", { amount: n, purpose: why.trim(), idempotencyKey: `${key}:${n}:${why.trim()}` }), "Sent to the assistant manager")}
      />
    </FormCard>
  );
}

function OpenSlip({ projectId, slip }: { projectId: string; slip: PettySlip }) {
  const { send, busy, error } = useSend(projectId);
  const holding = slip.status === "released";
  const entries = useQuery({
    queryKey: ["petty", projectId, slip.id],
    queryFn: ({ signal }) => fetchPettyEntries(slip.id, signal),
    enabled: !["requested", "approved"].includes(slip.status),
  });
  const active = (entries.data ?? []).filter((e) => e.status === "active");
  const got = Number(slip.releasedAmount);
  const spent = Number(slip.spentAmount);
  const left = Math.round((got - spent) * 100) / 100;
  const [adding, setAdding] = useState(false);
  const [what, setWhat] = useState("");
  const [amount, setAmount] = useState("");
  const [photo, setPhoto] = useState<string[]>([]);
  const [removing, setRemoving] = useState<string | null>(null);
  const n = readNumber(amount, 2);

  const add = async () => {
    const ok = await send(
      "add",
      async () => {
        const [ref] = await uploadPhotos(photo);
        return pettyAction(slip.id, "add_entry", { title: what.trim(), amount: n, receiptUrl: ref, expenseDate: pktServerTodayKey() });
      },
      "Saved"
    );
    if (ok) {
      setWhat("");
      setAmount("");
      setPhoto([]);
      setAdding(false);
    }
  };

  return (
    <Card entranceDelay={false}>
      <Badge label={pettyLabel(slip.status)} />
      {got > 0 ? (
        <View style={{ marginTop: space.lg }}>
          <Text style={{ color: colors.textMuted, ...type.label }}>{left < 0 ? "You spent extra" : "Cash left"}</Text>
          <Text style={{ color: left < 0 ? colors.warning : colors.text, fontVariant: ["tabular-nums"], ...type.hero }}>{money(Math.abs(left))}</Text>
          <Fact label="You got" value={money(got)} />
          <Fact label="You spent" value={money(spent)} />
        </View>
      ) : (
        <Text style={{ color: colors.text, marginTop: space.md, ...type.title }}>{money(Number(slip.approvedAmount ?? slip.requestedAmount))}</Text>
      )}
      <Text style={{ color: colors.textDim, marginTop: space.sm, ...type.bodySmall }}>{slip.purpose} · {dayText(slip.createdAt)}</Text>

      {holding && !adding ? (
        <View style={{ marginTop: space.lg }}>
          <Button title="Add what you spent" onPress={() => setAdding(true)} />
        </View>
      ) : null}
      {holding && adding ? (
        <View>
          <PhotoField label="Photo of the receipt" uris={photo} onChange={setPhoto} />
          <FieldLabel>What did you buy?</FieldLabel>
          <TextField value={what} onChangeText={setWhat} accessibilityLabel="What did you buy?" />
          <FieldLabel>How much? (PKR)</FieldLabel>
          <TextField value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="How much, in rupees" error={amount.trim() && n === null ? "Write a number" : null} />
          <View style={{ marginTop: space.xl, gap: space.md }}>
            <Button title="Save" disabled={!photo.length || !what.trim() || n === null} loading={busy === "add"} onPress={() => void add()} />
            <Button title="Cancel" variant="ghost" size="md" onPress={() => setAdding(false)} />
          </View>
        </View>
      ) : null}
      <ErrorNote error={error} />

      {entries.isLoading ? <View style={{ marginTop: space.lg }}><LoadingCards label="Loading receipts…" count={1} /></View> : null}
      {entries.isError ? <View style={{ marginTop: space.lg }}><InlineBanner tone="error" title="Could not load your receipts" detail="Pull down to try again." /></View> : null}
      {active.length ? (
        <View style={{ marginTop: space.lg, borderTopWidth: 1, borderTopColor: colors.divider }}>
          {active.map((e) => (
            <View key={e.id} style={{ paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: colors.text, ...type.body }}>{e.title}</Text>
                  <Text style={{ color: colors.textDim, ...type.bodySmall }}>{dayText(`${e.expenseDate}T12:00:00+05:00`)}</Text>
                </View>
                <Text style={{ color: colors.text, fontVariant: ["tabular-nums"], ...type.body }}>{money(e.amount)}</Text>
              </View>
              {holding && !adding ? (
                removing === e.id ? (
                  <View style={{ marginTop: space.sm, gap: space.sm }}>
                    <Button title="Yes, remove it" variant="danger" size="md" loading={busy === "remove"} onPress={() => void send("remove", () => pettyAction(slip.id, "void_entry", { entryId: e.id, reason: "Entered by mistake (phone app)" }), "Removed").then(() => setRemoving(null))} />
                    <Button title="Keep it" variant="ghost" size="md" onPress={() => setRemoving(null)} />
                  </View>
                ) : (
                  <Button title="Remove" variant="ghost" size="md" accessibilityLabel={`Remove ${e.title}`} style={{ alignSelf: "flex-start", marginTop: space.xs }} onPress={() => setRemoving(e.id)} />
                )
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {holding && !adding && active.length ? (
        <View style={{ marginTop: space.lg }}>
          <ConfirmButton
            title="Finished, send for checking"
            variant="secondary"
            question={left > 0 ? `Give ${money(left)} back to accounts. You cannot add more receipts after this.` : "You cannot add more receipts after this."}
            yes="Yes, send"
            loading={busy === "submit"}
            onConfirm={() => void send("submit", () => pettyAction(slip.id, "submit_statement"), "Sent for checking")}
          />
        </View>
      ) : null}
      {slip.status === "requested" ? (
        <View style={{ marginTop: space.lg }}>
          <ConfirmButton title="Cancel this request" variant="secondary" size="md" question="Cancel this cash request?" yes="Yes, cancel it" loading={busy === "cancel"} onConfirm={() => void send("cancel", () => pettyAction(slip.id, "cancel"), "Cancelled")} />
        </View>
      ) : null}
    </Card>
  );
}

function PettyBody({ projectId, detail }: { projectId: string; detail: ProjectDetail }) {
  const slips = useQuery({ queryKey: ["petty", projectId], queryFn: ({ signal }) => fetchPettySlips(projectId, signal) });
  if (slips.isLoading) return <LoadingCards label="Loading petty cash…" count={2} />;
  if (slips.isError && !slips.data) {
    return (
      <View>
        <InlineBanner tone="error" title="Could not load petty cash" detail={slips.error instanceof Error ? slips.error.message : undefined} />
        <Button title="Try again" variant="secondary" size="md" loading={slips.isFetching} onPress={() => void slips.refetch()} />
      </View>
    );
  }
  const rows = slips.data ?? [];
  const open = rows.filter((s) => !CLOSED.includes(s.status));
  const old = rows.filter((s) => CLOSED.includes(s.status));
  return (
    <View>
      <View style={{ gap: layout.stack }}>{open.map((s) => <OpenSlip key={s.id} projectId={projectId} slip={s} />)}</View>
      {!open.length ? (
        isWorking(detail.project) ? <AskCash projectId={projectId} /> : <InlineBanner title="Not open now" detail="Petty cash is given only while the work is going on." />
      ) : (
        <Text style={{ color: colors.textDim, marginTop: space.md, ...type.bodySmall }}>You can ask for more after this one is closed.</Text>
      )}
      {old.length ? <SectionHeader title="Before" /> : null}
      <ShowMore
        items={old}
        render={(s) => (
          <Card key={s.id} entranceDelay={false}>
            <Badge label={pettyLabel(s.status)} />
            <Text style={{ color: colors.text, marginTop: space.md, ...type.heading }}>{money(Number(s.releasedAmount) || Number(s.requestedAmount))}</Text>
            <Text style={{ color: colors.textDim, ...type.bodySmall }}>{s.purpose} · {dayText(s.createdAt)}</Text>
            {s.rejectReason ? <Text style={{ color: colors.warning, marginTop: space.sm, ...type.bodySmall }}>{s.rejectReason}</Text> : null}
          </Card>
        )}
      />
    </View>
  );
}

function PettyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ProjectPage projectId={id!}>
      {(d) =>
        d.project.roleInProject === "supervisor" ? (
          <PettyBody projectId={id!} detail={d} />
        ) : (
          <InlineBanner title="Only for the supervisor" detail="If you paid something yourself, use “I paid from my pocket”." />
        )
      }
    </ProjectPage>
  );
}

export default withErrorBoundary(PettyScreen, "petty cash");
