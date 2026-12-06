import { and, eq } from "drizzle-orm";
import { get as readPrivate } from '@/lib/storage';
import { z } from "zod";
import { db } from "@/lib/db/index";
import { statements } from "@/lib/db/finance";
import { apiAuthError, requireApiUser } from "@/lib/require-api-user";
import { withTenant } from '@/lib/db/tenant-context'

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
};

const MAX_BYTES = 3_100_000;

/**
 * Streams the privately stored original of one statement so it can be opened
 * in the browser. Ownership is enforced per query: the statement must belong
 * to the signed-in user AND to the company named in the query string.
 */
async function handleGET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireApiUser(req);
  if (!user) return apiAuthError(req);
  const { id } = await params;
  const company = new URL(req.url).searchParams.get("company") || "";
  if (!z.string().uuid().safeParse(id).success)
    return new Response(null, { status: 400 });
  if (!z.string().uuid().safeParse(company).success)
    return new Response(null, { status: 400 });
  const [statement] = await db
    .select({
      path: statements.path,
      format: statements.format,
      fy: statements.fy,
    })
    .from(statements)
    .where(
      and(
        eq(statements.owner, user.id),
        eq(statements.company, company),
        eq(statements.id, id),
      ),
    );
  if (!statement) return new Response(null, { status: 404 });
  const stored = await readPrivate(statement.path, {
    access: "private",
  }).catch((e) => {
    console.log("[v0] statement file read failed", id, e);
    return null;
  });
  if (!stored?.stream) return new Response(null, { status: 404 });
  const body = new Uint8Array(await new Response(stored.stream).arrayBuffer());
  if (body.byteLength > MAX_BYTES) return new Response(null, { status: 413 });
  const ext = z.string().regex(/^(pdf|csv|xlsx|xls)$/).safeParse(statement.format);
  return new Response(body, {
    headers: {
      "Content-Type": CONTENT_TYPES[statement.format] || "application/octet-stream",
      "Content-Disposition": `inline; filename="statement-${id.slice(0, 8)}-${statement.fy}.${ext.success ? ext.data : "bin"}"`,
      "Content-Length": String(body.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
