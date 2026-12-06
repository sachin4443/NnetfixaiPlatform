import { PDFParse } from "pdf-parse";
import { pathToFileURL } from "node:url";
import { apiAuthError, requireApiUser } from "@/lib/require-api-user";
import { mask } from "@/lib/finance-engine";
import { withTenant } from '@/lib/db/tenant-context'
async function handlePOST(req: Request) {
  if (!(await requireApiUser(req))) return apiAuthError(req)
  // Fail closed: a missing or malformed Content-Length is treated as too large
  // rather than silently accepted.
  const contentLength = Number(req.headers.get("content-length"));
  if (!Number.isFinite(contentLength) || contentLength <= 0 || contentLength > 3_100_000)
    return new Response(null, { status: 413 });
  const file = (await req.formData()).get("file");
  if (!(file instanceof File) || file.size > 3000000)
    return new Response(null, { status: 400 });
  const buf = new Uint8Array(await file.arrayBuffer());
  if (Buffer.from(buf.subarray(0, 5)).toString() !== "%PDF-")
    return new Response(null, { status: 400 });
  const { createRequire } = process.getBuiltinModule("node:module");
  const resolve = createRequire(`${process.cwd()}/package.json`);
  PDFParse.setWorker(
    pathToFileURL(
      createRequire(resolve.resolve("pdf-parse")).resolve(
        "pdfjs-dist/legacy/build/pdf.worker.mjs",
      ),
    ).href,
  );
  const parser = new PDFParse({ data: buf });
  try {
    const { text } = await parser.getText({ first: 3 });
    return Response.json(
      { text: mask(text.slice(0, 12000)) },
      { headers: { "Cache-Control": "private,no-store" } },
    );
  } catch {
    return Response.json(
      {
        error:
          "Unable to read this PDF. Check whether it is password-protected.",
      },
      { status: 422 },
    );
  } finally {
    await parser.destroy();
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
