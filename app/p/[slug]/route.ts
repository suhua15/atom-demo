import { prisma } from "@/lib/db";
import { renderPreviewHtml } from "@/lib/render-preview";
import { renderNotFoundHtml, renderOfflineHtml } from "@/lib/deploy";

function htmlResponse(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const deployment = await prisma.deployment.findUnique({
    where: { slug },
    include: { project: { select: { name: true } } },
  });
  if (!deployment) {
    return htmlResponse(renderNotFoundHtml(), 404);
  }
  if (deployment.status !== "live" || !deployment.liveVersionId) {
    return htmlResponse(renderOfflineHtml(deployment.project.name), 200);
  }

  const version = await prisma.version.findUnique({ where: { id: deployment.liveVersionId } });
  if (!version) {
    return htmlResponse(renderOfflineHtml(deployment.project.name), 200);
  }

  let files: Record<string, string>;
  try {
    files = JSON.parse(version.filesJson) as Record<string, string>;
  } catch {
    return htmlResponse(renderOfflineHtml(deployment.project.name), 500);
  }

  return htmlResponse(renderPreviewHtml(files, version.entry, deployment.project.name), 200);
}
