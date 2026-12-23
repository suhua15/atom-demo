import { NextResponse } from "next/server";
import { validateFiles } from "@/lib/agent/validate-files";
import { renderPreviewHtml } from "@/lib/render-preview";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体必须是 JSON" }, { status: 400 });
  }

  const files = typeof body === "object" && body !== null && "files" in body ? body.files : null;
  const validation = validateFiles(files);
  if (!validation.ok) {
    return NextResponse.json({ errors: validation.errors }, { status: 400 });
  }

  const html = renderPreviewHtml(validation.files);
  return NextResponse.json({ html });
}
