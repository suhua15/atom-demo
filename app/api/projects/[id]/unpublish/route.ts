import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { appendEvents, buildNoticeEvent } from "@/lib/agent/events";
import { publicPath } from "@/lib/deploy";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const project = await prisma.project.findUnique({
    where: { id },
    include: { deployment: true },
  });
  if (!project) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }
  if (!project.deployment) {
    return NextResponse.json({ error: "尚未发布" }, { status: 404 });
  }

  const deployment = await prisma.deployment.update({
    where: { id: project.deployment.id },
    data: { status: "unpublished" },
  });
  await appendEvents(id, [
    buildNoticeEvent({ text: `已下线公开页面：${publicPath(deployment.slug)}`, time: Date.now() }),
  ]);

  return NextResponse.json({
    slug: deployment.slug,
    status: deployment.status,
    updatedAt: deployment.updatedAt.toISOString(),
  });
}
