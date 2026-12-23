import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const url = new URL(request.url);
  const turnParam = url.searchParams.get("turn");
  const turn = turnParam !== null && /^\d+$/.test(turnParam) ? Number(turnParam) : null;

  const project = await prisma.project.findUnique({ where: { id }, select: { id: true } });
  if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });

  const rows = await prisma.runEvent.findMany({
    where: { projectId: id, ...(turn !== null ? { turn } : {}) },
    orderBy: { seq: "asc" },
  });

  const events = rows.map((row) => ({
    seq: row.seq,
    id: row.id,
    time: row.time.toISOString(),
    type: row.type,
    turn: row.turn,
    step: row.step,
    surfaceOp: row.surfaceOp,
    ignorable: row.ignorable,
    data: JSON.parse(row.data) as unknown,
  }));

  return NextResponse.json({ events });
}
