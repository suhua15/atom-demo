import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { loadTemplateFiles } from "@/lib/template";
import { DEFAULT_ENTRY } from "@/lib/render-preview";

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
  const files = loadTemplateFiles();
  const filesJson = JSON.stringify(files);
  const name = projectNameFromPrompt(trimmed);

  const project = await prisma.$transaction(async (tx) => {
    const created = await tx.project.create({
      data: { name },
    });
    await tx.message.create({
      data: { projectId: created.id, role: "user", content: trimmed },
    });
    const version = await tx.version.create({
      data: {
        projectId: created.id,
        seq: 1,
        parentVersionId: null,
        name: "初始版本",
        prompt: trimmed,
        filesJson,
        entry: DEFAULT_ENTRY,
        scaffoldVer: 1,
      },
    });
    return tx.project.update({
      where: { id: created.id },
      data: { currentVersionId: version.id },
      select: { id: true, name: true, currentVersionId: true },
    });
  });

  return NextResponse.json(
    { projectId: project.id, name: project.name, versionId: project.currentVersionId },
    { status: 201 },
  );
}
