import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { validateFiles } from "@/lib/agent/validate-files";
import { DEFAULT_ENTRY } from "@/lib/render-preview";
import { createClientGeneratedId } from "@/lib/agent/constants";
import { nextTurn } from "@/lib/agent/run";
import {
  appendEvents,
  buildNoticeEvent,
  buildTurnEndEvent,
  buildTurnStartEvent,
  buildUserMessageEvent,
} from "@/lib/agent/events";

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
    return { versionId: version.id, seq };
  });

  const turn = await nextTurn(id);
  const time = Date.now();
  await appendEvents(id, [
    buildTurnStartEvent({ turn, time }),
    buildUserMessageEvent({
      turn,
      step: 1,
      messageId: createClientGeneratedId(),
      text: "手动编辑代码",
      time,
    }),
    buildNoticeEvent({
      turn,
      text: `已保存手动编辑版本 v${result.seq}（基于 v${parentVersion?.seq ?? 0}）。`,
      time,
    }),
    buildTurnEndEvent({ turn, reason: "completed", time }),
  ]);

  return NextResponse.json({ versionId: result.versionId, seq: result.seq }, { status: 201 });
}
