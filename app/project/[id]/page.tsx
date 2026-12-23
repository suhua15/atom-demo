import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { parseSteps } from "@/lib/agent/steps";
import { ProjectWorkbench } from "./project-workbench";

function parseFiles(filesJson: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(filesJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const entries = Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string");
      return Object.fromEntries(entries);
    }
  } catch {
    return {};
  }
  return {};
}

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      messages: { orderBy: { createdAt: "asc" } },
      runs: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!project) notFound();

  const version = project.currentVersionId
    ? await prisma.version.findUnique({ where: { id: project.currentVersionId } })
    : null;
  const files = version ? parseFiles(version.filesJson) : {};
  const latestRun = project.runs[0];

  return (
    <ProjectWorkbench
      project={{ id: project.id, name: project.name }}
      version={version ? { id: version.id, seq: version.seq, name: version.name } : null}
      files={files}
      run={
        latestRun
          ? {
              id: latestRun.id,
              status: latestRun.status,
              steps: parseSteps(latestRun.stepsJson),
              error: latestRun.error,
            }
          : null
      }
      messages={project.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        createdAt: message.createdAt.toISOString(),
      }))}
    />
  );
}
