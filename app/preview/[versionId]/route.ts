import { prisma } from "@/lib/db";
import { renderPreviewHtml } from "@/lib/render-preview";

export async function GET(
  _request: Request,
  context: { params: Promise<{ versionId: string }> },
) {
  const { versionId } = await context.params;
  const version = await prisma.version.findUnique({ where: { id: versionId } });
  if (!version) {
    return new Response("版本不存在", { status: 404 });
  }

  let files: Record<string, string>;
  try {
    files = JSON.parse(version.filesJson) as Record<string, string>;
  } catch {
    return new Response("版本文件数据损坏", { status: 500 });
  }

  const html = renderPreviewHtml(files, version.entry);
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
