import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { scheduleRun } from "@/lib/agent/run";

const MAX_PROMPT_CHARS = 4000;

function projectNameFromPrompt(prompt: string): string {
  const firstLine = prompt.trim().split(/\r?\n/)[0].trim();
  return firstLine.length > 28 ? `${firstLine.slice(0, 28)}…` : firstLine;
}

export async function GET() {
  const projects = await prisma.project.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, createdAt: true },
  });
  return NextResponse.json({ projects });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体必须是 JSON" }, { status: 400 });
  }

  const prompt = typeof body === "object" && body !== null && "prompt" in body ? body.prompt : null;
  if (typeof prompt !== "string" || prompt.trim().length === 0) {
    return NextResponse.json({ error: "请输入需求描述" }, { status: 400 });
  }
  if (prompt.length > MAX_PROMPT_CHARS) {
    return NextResponse.json({ error: `需求描述不能超过 ${MAX_PROMPT_CHARS} 字` }, { status: 400 });
  }

  const trimmed = prompt.trim();
  const name = projectNameFromPrompt(trimmed);

  const { projectId, runId } = await prisma.$transaction(async (tx) => {
    const project = await tx.project.create({ data: { name } });
    await tx.message.create({ data: { projectId: project.id, role: "user", content: trimmed } });
    const run = await tx.run.create({ data: { projectId: project.id, prompt: trimmed } });
    return { projectId: project.id, runId: run.id };
  });

  scheduleRun(runId);

  return NextResponse.json({ projectId, runId }, { status: 201 });
}
