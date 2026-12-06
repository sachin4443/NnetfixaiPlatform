import { apiAuthError, requireApiUser } from "@/lib/require-api-user";
import { readPdfStatement, SCANNED_PDF_MESSAGE } from "@/lib/finance/statement-pdf";
import { withTenant } from '@/lib/db/tenant-context'

export const maxDuration = 300;

/**
 * Preview of a PDF bank statement: the bank lines read from every page (inside
 * the portal, no outside service; scanned PDFs with OCR), the opening / closing balance and any
 * warnings. Nothing is saved here; "Confirm import" saves the statement.
 */
async function handlePOST(req: Request) {
  if (!(await requireApiUser(req))) return apiAuthError(req)
  // Fail closed: a missing or malformed Content-Length is treated as too large.
  const contentLength = Number(req.headers.get("content-length"));
  if (!Number.isFinite(contentLength) || contentLength <= 0 || contentLength > 3_100_000)
    return Response.json({ error: "Choose a PDF under 3 MB." }, { status: 413 });
  const file = (await req.formData()).get("file");
  if (!(file instanceof File) || file.size > 3000000)
    return Response.json({ error: "Choose a PDF under 3 MB." }, { status: 400 });
  const buf = new Uint8Array(await file.arrayBuffer());
  if (Buffer.from(buf.subarray(0, 5)).toString() !== "%PDF-")
    return Response.json({ error: "This file is not a PDF." }, { status: 400 });
  try {
    const statement = await readPdfStatement(buf);
    return Response.json(
      { ...statement, message: statement.scanned && !statement.rows.length ? SCANNED_PDF_MESSAGE : undefined },
      { headers: { "Cache-Control": "private,no-store" } },
    );
  } catch (error) {
    console.error("statement PDF could not be read", (error as Error).message);
    return Response.json(
      { error: "Unable to read this PDF. Check whether it is password-protected; if so, save an unlocked copy and upload that." },
      { status: 422 },
    );
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
