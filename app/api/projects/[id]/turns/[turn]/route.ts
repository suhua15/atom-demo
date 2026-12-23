import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getLiveFiles, getLiveSteps, turnKey } from "@/lib/agent/live";
import { deriveTurnOutcome, projectTurnSteps, type ProjectedEventRow } from "@/lib/agent/projection";

function parseEventRows(rows: { type: string; turn: number | null; time: Date; data: string }[]): ProjectedEventRow[] {
  return rows.map((row) => {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(row.data);
    } catch {
      parsed = null;
    }
    return { type: row.type, turn: row.turn, time: row.time.toISOString(), data: parsed };
  });
}

export async function GET(_request: Request, context: { params: Promise<{ id: string; turn: string }> }) {
  const { id, turn: turnParam } = await context.params;
  const turn = Number(turnParam);
  if (!Number.isInteger(turn) || turn < 1) {
    return NextResponse.json({ error: "无效的轮次" }, { status: 400 });
  }
  const project = await prisma.project.findUnique({ where: { id }, select: { id: true } });
  if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });

  const rows = await prisma.runEvent.findMany({
    where: { projectId: id, turn },
    orderBy: { seq: "asc" },
    select: { type: true, turn: true, time: true, data: true },
  });
  if (rows.length === 0) {
    return NextResponse.json({ error: "轮次不存在" }, { status: 404 });
  }
  const events = parseEventRows(rows);
  const outcome = deriveTurnOutcome(events, turn);
  const steps =
    outcome.status === "running"
      ? (getLiveSteps(turnKey(id, turn)) ?? projectTurnSteps(events, turn))
      : projectTurnSteps(events, turn);

  const liveFiles = outcome.status === "running" ? getLiveFiles(turnKey(id, turn)) : undefined;
  return NextResponse.json({
    turn,
    status: outcome.status,
    error: outcome.error,
    steps,
    ...(liveFiles ? { files: liveFiles } : {}),
  });
}
