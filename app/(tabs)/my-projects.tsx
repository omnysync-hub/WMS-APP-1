import { ProjectsHome } from "@/components/projects/ProjectsHome";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";

/** Same list as /projects; a tab only for people who have no Jobs/Expenses/Meter tabs. */
export default withErrorBoundary(ProjectsHome, "your projects");
