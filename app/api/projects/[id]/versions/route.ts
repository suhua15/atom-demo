import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { validateFiles } from "@/lib/agent/validate-files";
import { DEFAULT_ENTRY } from "@/lib/render-preview";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体必须是 JSON" }, { status: 400 });
  }

  const rawFiles = typeof body === "object" && body !== null && "files" in body ? body.files : null;
  const validation = validateFiles(rawFiles);
  if (!validation.ok) {
    return NextResponse.json({ errors: validation.errors }, { status: 400 });
  }

  const project = await prisma.project.findUnique({ where: { id } });
  if (!project) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  const parentVersion = project.currentVersionId
    ? await prisma.version.findUnique({ where: { id: project.currentVersionId } })
    : null;

  const result = await prisma.$transaction(async (tx) => {
    const latest = await tx.version.findFirst({
      where: { projectId: id },
      orderBy: { seq: "desc" },
      select: { seq: true },
    });
    const seq = (latest?.seq ?? 0) + 1;

    const version = await tx.version.create({
      data: {
        projectId: id,
        seq,
        parentVersionId: parentVersion?.id ?? null,
        name: "手动编辑",
        prompt: "手动编辑代码",
        filesJson: JSON.stringify(validation.files),
        entry: parentVersion?.entry ?? DEFAULT_ENTRY,
        scaffoldVer: 1,
      },
    });
    await tx.project.update({ where: { id }, data: { currentVersionId: version.id } });
    await tx.message.create({
      data: {
        projectId: id,
        role: "assistant",
        content: `已保存手动编辑版本 v${seq}（基于 v${parentVersion?.seq ?? 0}）。`,
      },
    });
    return { versionId: version.id, seq };
  });

  return NextResponse.json(result, { status: 201 });
}
