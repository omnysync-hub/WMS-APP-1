import { useState } from "react";
import { Linking, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { FileText } from "lucide-react-native";
import { ErrorNote, ProjectPage } from "@/components/projects/kit";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { colors, icon, layout, space, type } from "@/constants/theme";
import { dayText } from "@/lib/projectText";
import { ProjectActionError, projectFileUrl } from "@/services/projectsService";
import type { SiteDocument } from "@/types/projects";

function FileCard({ projectId, doc, drawing }: { projectId: string; doc: SiteDocument; drawing?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ProjectActionError | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      await Linking.openURL(await projectFileUrl(projectId, doc.id));
    } catch (e) {
      setError(e instanceof ProjectActionError ? e : new ProjectActionError("This phone could not open the file."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card entranceDelay={false}>
      <Text style={{ color: colors.text, ...type.heading }}>{doc.title}</Text>
      <Text style={{ color: colors.textMuted, marginTop: space.xs, ...type.bodySmall }}>
        {[drawing && doc.drawingNo ? `No. ${doc.drawingNo}` : null, drawing ? `Version ${doc.revisionNo ?? 0}` : null, dayText(doc.createdAt)].filter(Boolean).join(" · ")}
      </Text>
      <Button title="Open" variant="secondary" size="md" style={{ marginTop: space.lg }} loading={busy} disabled={!doc.hasFile} accessibilityLabel={`Open ${doc.title}`} onPress={() => void open()} />
      <ErrorNote error={error} />
    </Card>
  );
}

function DrawingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ProjectPage projectId={id!} intro="Only the newest drawings the client approved are shown. Work from these.">
      {(d) => {
        const papers = d.documents.filter((x) => x.kind !== "drawing" && x.hasFile);
        return (
          <View>
            {d.latestDrawings.length ? (
              <View style={{ gap: layout.stack }}>{d.latestDrawings.map((x) => <FileCard key={x.id} projectId={id!} doc={x} drawing />)}</View>
            ) : (
              <EmptyState icon={<FileText size={icon.empty} color={colors.textMuted} />} title="No approved drawing yet" message="Do not use an old copy. Ask the office first." />
            )}
            {papers.length ? <SectionHeader title="Other papers" /> : null}
            <View style={{ gap: layout.stack }}>{papers.map((x) => <FileCard key={x.id} projectId={id!} doc={x} />)}</View>
          </View>
        );
      }}
    </ProjectPage>
  );
}

export default withErrorBoundary(DrawingsScreen, "drawings");
