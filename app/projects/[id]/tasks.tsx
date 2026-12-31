import { useState } from "react";
import { Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { CheckCircle2, Clock, ListChecks } from "lucide-react-native";
import { Badge, ConfirmButton, ErrorNote, ProjectPage, useSend } from "@/components/projects/kit";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { TextField } from "@/components/ui/TextField";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { colors, icon, layout, space, type } from "@/constants/theme";
import { dayText, qty, taskLabel } from "@/lib/projectText";
import { projectAction } from "@/services/projectsService";
import type { SiteTask } from "@/types/projects";

function TaskCard({ projectId, task }: { projectId: string; task: SiteTask }) {
  const { send, busy, error } = useSend(projectId);
  const [problem, setProblem] = useState<string | null>(null);
  const act = (action: string, done: string, fields = {}) =>
    send(action, () => projectAction(projectId, action, { taskId: task.id, ...fields }), done);
  const closed = ["Completed", "Verified"].includes(task.status);

  return (
    <Card entranceDelay={false}>
      <Badge label={taskLabel(task.status, task.needsMyAcceptance)} />
      <Text style={{ color: colors.text, marginTop: space.md, ...type.heading }}>{task.title}</Text>
      {task.description ? <Text style={{ color: colors.textMuted, marginTop: space.xs, ...type.body }}>{task.description}</Text> : null}
      {task.dueDate ? (
        <Text style={{ color: task.overdue ? colors.danger : colors.textMuted, marginTop: space.xs, ...type.bodySmall }}>
          {task.overdue ? "Late. It was due " : "Finish by "}{dayText(task.dueDate).replace("Today", "today")}
        </Text>
      ) : null}

      {task.boqLines.length ? (
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          {task.boqLines.map((l) => (
            <View key={l.boqItemId} style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
              <Text style={{ color: colors.text, flex: 1, ...type.body }}>{l.description}</Text>
              <Text style={{ color: colors.textMuted, ...type.body }}>{qty(l.qtySlice || l.plannedQty, l.unit)}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {task.assignments.length ? (
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          {task.assignments.map((a) => {
            const ok = a.status === "Accepted";
            return (
              <View key={a.employeeId} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                {ok ? <CheckCircle2 size={icon.inline} color={colors.success} /> : <Clock size={icon.inline} color={colors.warning} />}
                <Text style={{ color: colors.textMuted, flex: 1, ...type.bodySmall }}>{a.name}: {ok ? "accepted" : "not accepted yet"}</Text>
              </View>
            );
          })}
        </View>
      ) : null}

      <View style={{ marginTop: closed ? 0 : space.lg, gap: space.md }}>
        {task.needsMyAcceptance ? (
          <Button title="Accept task" loading={busy === "task_accept"} onPress={() => void act("task_accept", "Task accepted")} />
        ) : task.canStart ? (
          <Button title="Start task" loading={busy === "task_start"} onPress={() => void act("task_start", "Task started")} />
        ) : task.canComplete ? (
          <ConfirmButton
            title="Task is done"
            question="Is all the work in this task done? The manager will come to check it."
            yes="Yes, it is done"
            loading={busy === "task_complete"}
            onConfirm={() => void act("task_complete", "Sent to the manager to check")}
          />
        ) : null}
        {closed ? null : problem === null ? (
          <Button title="Tell manager a problem" variant="ghost" size="md" onPress={() => setProblem("")} />
        ) : (
          <View style={{ gap: space.md }}>
            <TextField label="What is the problem?" value={problem} onChangeText={setProblem} multiline style={{ minHeight: 90, textAlignVertical: "top" }} />
            <Button
              title="Send to manager"
              variant="secondary"
              disabled={!problem.trim()}
              loading={busy === "task_issue"}
              onPress={() => void act("task_issue", "Manager has been told", { note: problem.trim() }).then((ok) => { if (ok) setProblem(null); })}
            />
            <Button title="Cancel" variant="ghost" size="md" onPress={() => setProblem(null)} />
          </View>
        )}
      </View>
      <ErrorNote error={error} />
    </Card>
  );
}

function TasksScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ProjectPage projectId={id!}>
      {(d) =>
        d.tasks.length ? (
          <View style={{ gap: layout.stack }}>
            {[...d.tasks]
              .sort((a, b) => rank(a) - rank(b))
              .map((t) => <TaskCard key={t.id} projectId={id!} task={t} />)}
          </View>
        ) : (
          <EmptyState icon={<ListChecks size={icon.empty} color={colors.textMuted} />} title="No tasks yet" message="Your manager will send you tasks here." />
        )
      }
    </ProjectPage>
  );
}
const rank = (t: SiteTask) => (t.needsMyAcceptance ? 0 : ["Completed", "Verified"].includes(t.status) ? 2 : 1);

export default withErrorBoundary(TasksScreen, "your tasks");
