import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { appendEvents, buildNoticeEvent } from "@/lib/agent/events";
import { generateSlug, publicPath } from "@/lib/deploy";

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = await readBody(request);

  const project = await prisma.project.findUnique({
    where: { id },
    include: { deployment: true },
  });
  if (!project) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  const requestedVersionId = typeof body.versionId === "string" && body.versionId.length > 0 ? body.versionId : null;
  if ("versionId" in body && body.versionId !== undefined && requestedVersionId === null) {
    return NextResponse.json({ error: "versionId 无效" }, { status: 400 });
  }
  const versionId = requestedVersionId ?? project.currentVersionId;
  if (!versionId) {
    return NextResponse.json({ error: "还没有可发布的版本" }, { status: 400 });
  }

  const version = await prisma.version.findUnique({ where: { id: versionId } });
  if (!version || version.projectId !== id) {
    return NextResponse.json({ error: "版本不存在" }, { status: 404 });
  }

  const existing = project.deployment;
  let deployment = existing;
  if (!deployment) {
    let slug = generateSlug();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const taken = await prisma.deployment.findUnique({ where: { slug }, select: { id: true } });
      if (!taken) break;
      slug = generateSlug();
    }
    deployment = await prisma.deployment.create({
      data: { projectId: id, slug, liveVersionId: version.id, status: "live" },
    });
  } else {
    deployment = await prisma.deployment.update({
      where: { id: deployment.id },
      data: { liveVersionId: version.id, status: "live" },
    });
  }

  const notice = existing
    ? existing.status === "live"
      ? `已将线上版本更新为 v${version.seq}（${publicPath(deployment.slug)}）`
      : `已重新发布 v${version.seq}：${publicPath(deployment.slug)}`
    : `已发布 v${version.seq}：${publicPath(deployment.slug)}`;
  await appendEvents(id, [buildNoticeEvent({ text: notice, time: Date.now() })]);

  return NextResponse.json({
    slug: deployment.slug,
    url: publicPath(deployment.slug),
    status: deployment.status,
    liveVersionId: deployment.liveVersionId,
    liveSeq: version.seq,
    updatedAt: deployment.updatedAt.toISOString(),
  });
}
