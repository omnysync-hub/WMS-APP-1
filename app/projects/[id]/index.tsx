import { Linking, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Banknote, ClipboardList, FileText, Flag, ListChecks, Package, Phone, Receipt, Wrench } from "lucide-react-native";
import { MenuGroup, MenuRow, ProjectPage, RowLine, useMyId } from "@/components/projects/kit";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { colors, icon, layout, radius, space, type } from "@/constants/theme";
import { isWorking, nextStep, percentDone, roleLabel } from "@/lib/projectText";
import { pktDateKey, pktServerTodayKey } from "@/lib/pktTime";

function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const myId = useMyId();
  const open = (screen: string) => router.push(`/projects/${id}/${screen}` as never);
  const ic = (Icon: typeof Flag) => <Icon size={icon.row} color={colors.focus} />;

  return (
    <ProjectPage projectId={id!}>
      {(d) => {
        const p = d.project;
        const step = nextStep(d, myId);
        const done = percentDone(p);
        const supervisor = p.roleInProject === "supervisor";
        const siteTeam = supervisor || p.roleInProject === "member";
        const toAccept = d.tasks.filter((t) => t.needsMyAcceptance).length;
        const openTasks = d.tasks.filter((t) => !["Completed", "Verified"].includes(t.status)).length;
        const sentToday = d.dailyProgress.some((r) => pktDateKey(r.date) === pktServerTodayKey());
        const arriving = d.materialRequests.filter((m) => m.quantities.qtyInTransit > 0).length;
        const onSite = d.materialRequests.filter((m) => m.quantities.qtyOnSite > 0).length;
        const myTools = d.assetCustody.filter((c) => c.issuedToId === myId && c.status !== "returned");
        const toolsToConfirm = myTools.filter((c) => c.status === "issued").length;
        return (
          <View>
            <Text accessibilityRole="header" style={{ color: colors.text, ...type.title }}>{p.name}</Text>
            <Text style={{ color: colors.textMuted, marginTop: space.xs, ...type.bodySmall }}>
              {[p.customer?.name, p.siteAddress].filter(Boolean).join(" · ")}
            </Text>
            <Text style={{ color: colors.textDim, marginTop: space.xs, ...type.bodySmall }}>{roleLabel(p.roleInProject)}</Text>

            <Card entranceDelay={false} style={{ marginTop: space.lg, borderColor: step.button ? colors.focus : colors.borderCard }}>
              <Text style={{ color: step.button ? colors.focus : colors.textDim, ...type.label }}>{step.button ? "Do this now" : "Now"}</Text>
              <Text style={{ color: colors.text, marginTop: space.xs, ...type.title }}>{step.title}</Text>
              <Text style={{ color: colors.textMuted, marginTop: space.xs, ...type.body }}>{step.detail}</Text>
              {step.button && step.screen ? <Button title={step.button} style={{ marginTop: space.lg }} onPress={() => open(step.screen!)} /> : null}
            </Card>

            {p.boqItems.length ? (
              <View style={{ marginTop: layout.section }} accessibilityLabel={`${done} percent of the work is done`}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: space.sm }}>
                  <Text style={{ color: colors.textMuted, ...type.label }}>Work done</Text>
                  <Text style={{ color: colors.text, ...type.label }}>{done}%</Text>
                </View>
                <View style={{ height: 10, borderRadius: radius.full, backgroundColor: colors.surfaceElevated, overflow: "hidden" }}>
                  <View style={{ width: `${done}%`, height: "100%", backgroundColor: colors.success }} />
                </View>
              </View>
            ) : null}

            <MenuGroup title="Work">
              <MenuRow icon={ic(ListChecks)} title="Tasks" alert={toAccept > 0} detail={toAccept ? `${toAccept} to accept` : openTasks ? `${openTasks} open` : d.tasks.length ? "All done" : "None yet"} onPress={() => open("tasks")} />
              {siteTeam ? (<><RowLine /><MenuRow icon={ic(ClipboardList)} title="Today's work" alert={isWorking(p) && !sentToday} detail={sentToday ? "Sent today" : isWorking(p) ? "Not sent today" : "Opens when work starts"} onPress={() => open("progress")} /></>) : null}
              <RowLine />
              <MenuRow icon={ic(FileText)} title="Drawings" detail={d.latestDrawings.length ? `${d.latestDrawings.length} approved` : "None approved yet"} onPress={() => open("drawings")} />
            </MenuGroup>

            {supervisor ? (
              <MenuGroup title="Things you need">
                <MenuRow icon={ic(Package)} title="Material" alert={arriving > 0} detail={arriving ? `${arriving} to sign for` : onSite ? `${onSite} on site` : "Ask for material"} onPress={() => open("material")} />
                <RowLine />
                <MenuRow icon={ic(Wrench)} title="Tools" alert={toolsToConfirm > 0} detail={toolsToConfirm ? `${toolsToConfirm} to confirm` : myTools.length ? `${myTools.length} with you` : "Ask for a tool"} onPress={() => open("tools")} />
                <RowLine />
                <MenuRow icon={ic(Banknote)} title="Petty cash" detail="Ask for cash, add receipts" onPress={() => open("petty")} />
              </MenuGroup>
            ) : null}

            {siteTeam ? (
              <MenuGroup title={supervisor ? "Other" : "My things"}>
                <MenuRow icon={ic(Receipt)} title="I paid from my pocket" detail="Get your own money back" onPress={() => open("expenses")} />
                {!supervisor && myTools.length ? (<><RowLine /><MenuRow icon={ic(Wrench)} title="Tools" alert={toolsToConfirm > 0} detail={toolsToConfirm ? `${toolsToConfirm} to confirm` : `${myTools.length} with you`} onPress={() => open("tools")} /></>) : null}
                {supervisor ? (<><RowLine /><MenuRow icon={ic(Flag)} title="Finish the work" detail={p.completionReportedAt ? "Office has been told" : "When everything is done"} onPress={() => open("finish")} /></>) : null}
              </MenuGroup>
            ) : (
              <Text style={{ color: colors.textMuted, marginTop: layout.section, ...type.bodySmall }}>
                Approvals and budgets are done in the office system on a computer.
              </Text>
            )}

            <MenuGroup title="People">
              <View style={{ padding: layout.rowPadding, gap: space.md }}>
                {([["Supervisor", p.supervisorName], ["Assistant manager", p.assistantManagerName], ["Project manager", p.managerName], ["Client contact", p.contactName]] as const)
                  .filter(([, name]) => !!name)
                  .map(([job, name]) => (
                    <View key={job}>
                      <Text style={{ color: colors.textDim, ...type.bodySmall }}>{job}</Text>
                      <Text style={{ color: colors.text, ...type.body }}>{name}</Text>
                    </View>
                  ))}
                {p.contactPhone ? (
                  <Button size="md" variant="secondary" title="Call client contact" icon={<Phone size={icon.control} color={colors.text} />} onPress={() => void Linking.openURL(`tel:${p.contactPhone!.replace(/[^\d+]/g, "")}`).catch(() => {})} />
                ) : null}
              </View>
            </MenuGroup>
          </View>
        );
      }}
    </ProjectPage>
  );
}

export default withErrorBoundary(ProjectScreen, "this project");
