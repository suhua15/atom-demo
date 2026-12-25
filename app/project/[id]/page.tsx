import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getLiveSteps, turnKey } from "@/lib/agent/live";
import { deriveTurnOutcome, projectBubbles, projectTurnSteps, type ProjectedEventRow } from "@/lib/agent/projection";
import { diffFileMaps } from "@/lib/version-diff";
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

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string; diff?: string }>;
}) {
  const { id } = await params;
  const { version: requestedVersionId, diff: diffParam } = await searchParams;

  const project = await prisma.project.findUnique({
    where: { id },
    include: { versions: { orderBy: { seq: "desc" } }, deployment: true },
  });
  if (!project) notFound();

  const currentVersion = project.currentVersionId
    ? project.versions.find((item) => item.id === project.currentVersionId) ?? null
    : null;
  const requestedVersion = requestedVersionId
    ? project.versions.find((item) => item.id === requestedVersionId) ?? null
    : null;
  const viewedVersion = requestedVersion ?? currentVersion;
  const files = viewedVersion ? parseFiles(viewedVersion.filesJson) : {};
  const parentVersion =
    viewedVersion?.parentVersionId
      ? project.versions.find((item) => item.id === viewedVersion.parentVersionId) ?? null
      : null;
  const diff =
    diffParam === "1" && viewedVersion
      ? {
          baseSeq: parentVersion?.seq ?? null,
          files: diffFileMaps(parentVersion ? parseFiles(parentVersion.filesJson) : {}, files),
        }
      : null;

  const eventRows = await prisma.runEvent.findMany({
    where: { projectId: id },
    orderBy: { seq: "asc" },
    select: { type: true, turn: true, time: true, data: true },
  });
  const events: ProjectedEventRow[] = eventRows.map((row) => {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(row.data);
    } catch {
      parsed = null;
    }
    return { type: row.type, turn: row.turn, time: row.time.toISOString(), data: parsed };
  });

  const bubbles = projectBubbles(events);
  const turnNumbers = [...new Set(events.map((event) => event.turn).filter((turn): turn is number => typeof turn === "number"))].sort(
    (a, b) => a - b,
  );
  const turnViews = turnNumbers.map((turn) => {
    const outcome = deriveTurnOutcome(events, turn);
    const staticSteps = projectTurnSteps(events, turn);
    const steps = outcome.status === "running" ? (getLiveSteps(turnKey(id, turn)) ?? staticSteps) : staticSteps;
    const user = bubbles.find((bubble) => bubble.turn === turn && bubble.role === "user") ?? null;
    const assistant = bubbles.find((bubble) => bubble.turn === turn && bubble.role === "assistant") ?? null;
    return {
      turn,
      user: user ? { id: user.id, content: user.content, createdAt: user.createdAt } : null,
      assistant: assistant ? { id: assistant.id, content: assistant.content, createdAt: assistant.createdAt } : null,
      steps,
      status: outcome.status,
      error: outcome.error,
    };
  });
  const deployment = project.deployment
    ? {
        slug: project.deployment.slug,
        status: project.deployment.status,
        liveVersionId: project.deployment.liveVersionId,
        liveSeq:
          project.versions.find((item) => item.id === project.deployment?.liveVersionId)?.seq ?? null,
      }
    : null;
  const latestView = turnViews.length > 0 ? turnViews[turnViews.length - 1] : null;
  const run = latestView
    ? { turn: latestView.turn, status: latestView.status, steps: latestView.steps, error: latestView.error }
    : null;

  return (
    <ProjectWorkbench
      project={{ id: project.id, name: project.name }}
      version={
        viewedVersion
          ? { id: viewedVersion.id, seq: viewedVersion.seq, name: viewedVersion.name }
          : null
      }
      currentVersionSeq={currentVersion?.seq ?? null}
      viewingHistorical={viewedVersion !== null && currentVersion !== null && viewedVersion.id !== currentVersion.id}
      versions={project.versions.map((item) => ({
        id: item.id,
        seq: item.seq,
        name: item.name,
        parentVersionId: item.parentVersionId,
        createdAt: item.createdAt.toISOString(),
      }))}
      files={files}
      diff={diff}
      deployment={deployment}
      run={run}
      turns={turnViews}
    />
  );
}
