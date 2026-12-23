import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { cancelRunningTurn } from "@/lib/agent/run";
import { appendEvents, buildNoticeEvent, buildTurnEndEvent } from "@/lib/agent/events";
import { deriveTurnOutcome, type ProjectedEventRow } from "@/lib/agent/projection";

export async function POST(_request: Request, context: { params: Promise<{ id: string; turn: string }> }) {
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
  if (rows.length === 0) return NextResponse.json({ error: "轮次不存在" }, { status: 404 });

  const events: ProjectedEventRow[] = rows.map((row) => {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(row.data);
    } catch {
      parsed = null;
    }
    return { type: row.type, turn: row.turn, time: row.time.toISOString(), data: parsed };
  });
  const outcome = deriveTurnOutcome(events, turn);
  if (outcome.status !== "running") {
    return NextResponse.json({ status: outcome.status });
  }

  const aborted = cancelRunningTurn(id, turn);
  if (!aborted) {
    // 运行时控制器已丢失（进程重启）：直接按事件收口为已取消
    const time = Date.now();
    await appendEvents(id, [
      buildNoticeEvent({ turn, text: "已取消本次生成，当前版本保持不变。", time }),
      buildTurnEndEvent({ turn, reason: "aborted", time }),
    ]);
    return NextResponse.json({ status: "cancelled" });
  }

  return NextResponse.json({ status: "cancelling" });
}
