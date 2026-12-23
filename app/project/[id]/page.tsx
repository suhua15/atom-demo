import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { highlightFiles } from "@/lib/highlight";
import { ProjectWorkbench } from "./project-workbench";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      messages: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!project || !project.currentVersionId) notFound();

  const version = await prisma.version.findUnique({ where: { id: project.currentVersionId } });
  if (!version) notFound();

  let files: Record<string, string> = {};
  try {
    const parsed: unknown = JSON.parse(version.filesJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const entries = Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string");
      files = Object.fromEntries(entries);
    }
  } catch {
    files = {};
  }

  const highlightedFiles = await highlightFiles(files);

  return (
    <ProjectWorkbench
      project={{ id: project.id, name: project.name }}
      version={{ id: version.id, seq: version.seq, name: version.name }}
      highlightedFiles={highlightedFiles}
      messages={project.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        createdAt: message.createdAt.toISOString(),
      }))}
    />
  );
}
