import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { scheduleRun } from "@/lib/agent/run";

const MAX_PROMPT_CHARS = 4000;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体必须是 JSON" }, { status: 400 });
  }

  const content = typeof body === "object" && body !== null && "prompt" in body ? body.prompt : null;
  if (typeof content !== "string" || content.trim().length === 0) {
    return NextResponse.json({ error: "请输入修改需求" }, { status: 400 });
  }
  if (content.length > MAX_PROMPT_CHARS) {
    return NextResponse.json({ error: `需求描述不能超过 ${MAX_PROMPT_CHARS} 字` }, { status: 400 });
  }

  const project = await prisma.project.findUnique({ where: { id } });
  if (!project) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  const trimmed = content.trim();
  const { runId } = await prisma.$transaction(async (tx) => {
    await tx.message.create({ data: { projectId: id, role: "user", content: trimmed } });
    const run = await tx.run.create({ data: { projectId: id, prompt: trimmed } });
    return { runId: run.id };
  });

  scheduleRun(runId);

  return NextResponse.json({ runId }, { status: 201 });
}
