import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { loadTemplateFiles } from "@/lib/template";
import { DEFAULT_ENTRY } from "@/lib/render-preview";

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
  const filesJson = JSON.stringify(loadTemplateFiles());
  const current = project.currentVersionId
    ? await prisma.version.findUnique({ where: { id: project.currentVersionId } })
    : null;

  const result = await prisma.$transaction(async (tx) => {
    const latest = await tx.version.findFirst({
      where: { projectId: id },
      orderBy: { seq: "desc" },
      select: { seq: true },
    });
    const seq = (latest?.seq ?? 0) + 1;

    await tx.message.create({
      data: { projectId: id, role: "user", content: trimmed },
    });
    const version = await tx.version.create({
      data: {
        projectId: id,
        seq,
        parentVersionId: current?.id ?? null,
        name: `第 ${seq} 版`,
        prompt: trimmed,
        filesJson,
        entry: DEFAULT_ENTRY,
        scaffoldVer: 1,
      },
    });
    await tx.project.update({
      where: { id },
      data: { currentVersionId: version.id },
    });
    return { versionId: version.id, seq };
  });

  return NextResponse.json(result, { status: 201 });
}
