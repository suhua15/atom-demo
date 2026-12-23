import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体必须是 JSON" }, { status: 400 });
  }

  const versionId = typeof body === "object" && body !== null && "versionId" in body ? body.versionId : null;
  if (typeof versionId !== "string" || versionId.length === 0) {
    return NextResponse.json({ error: "缺少 versionId" }, { status: 400 });
  }

  const version = await prisma.version.findUnique({ where: { id: versionId } });
  if (!version || version.projectId !== id) {
    return NextResponse.json({ error: "版本不存在" }, { status: 404 });
  }

  await prisma.project.update({
    where: { id },
    data: { currentVersionId: versionId },
  });

  return NextResponse.json({ currentVersionId: versionId, seq: version.seq });
}
