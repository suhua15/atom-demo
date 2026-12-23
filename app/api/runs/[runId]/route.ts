import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { parseSteps } from "@/lib/agent/steps";

export async function GET(_request: Request, context: { params: Promise<{ runId: string }> }) {
  const { runId } = await context.params;
  const run = await prisma.run.findUnique({ where: { id: runId } });
  if (!run) {
    return NextResponse.json({ error: "运行不存在" }, { status: 404 });
  }
  return NextResponse.json({
    id: run.id,
    status: run.status,
    steps: parseSteps(run.stepsJson),
    error: run.error,
    versionId: run.versionId,
  });
}
