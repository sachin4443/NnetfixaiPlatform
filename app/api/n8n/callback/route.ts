import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { verified } from "@/lib/finance-gateway";
import { db } from "@/lib/db/index";
import { statements, lines } from "@/lib/db/finance";
import { organizationMasterAuditLogs as log } from "@/lib/db/schema";
import { mask } from "@/lib/finance-engine";
import { withTenant } from '@/lib/db/tenant-context'
async function handlePOST(req: Request) {
  if (Number(req.headers.get("content-length")) > 1_000_000)
    return new Response(null, { status: 413 });
  const body = await req.text();
  if (
    body.length > 1_000_000 ||
    !verified(body, req.headers.get("x-netfix-signature"))
  )
    return new Response(null, { status: 403 });
  const result = z
    .object({
      job: z.uuid(),
      statement: z.uuid(),
      company: z.uuid(),
      owner: z.string().min(1).max(150),
      timestamp: z.iso.datetime(),
      lines: z
        .array(
          z.object({
            date: z.iso.date(),
            narration: z.string().min(1).max(600).transform(mask),
            amount: z.string().regex(/^-?\d{1,13}(\.\d{1,2})?$/),
          }),
        )
        .min(1)
        .max(1000),
    })
    .safeParse(
      await Promise.resolve()
        .then(() => JSON.parse(body))
        .catch(() => null),
    );
  if (
    !result.success ||
    Math.abs(Date.now() - Date.parse(result.data.timestamp)) > 300000
  )
    return new Response(null, { status: 400 });
  const p = result.data;
  const ok = await db.transaction(async (tx) => {
    const [s] = await tx
      .update(statements)
      .set({ status: "OCR imported · review required", updated: new Date() })
      .where(
        and(
          eq(statements.id, p.statement),
          eq(statements.owner, p.owner),
          eq(statements.company, p.company),
          eq(statements.status, "OCR pending " + p.job),
        ),
      )
      .returning({ id: statements.id, fy: statements.fy });
    if (!s) return false;
    await tx
      .insert(lines)
      .values(
        p.lines.map((l) => ({
          ...l,
          statement: s.id,
          owner: p.owner,
          company: p.company,
          fy: s.fy,
        })),
      );
    await tx
      .insert(log)
      .values({
        ownerUserId: p.owner,
        organizationId: p.company,
        sectionKey: "finance",
        recordId: s.id,
        action: "ocr_callback",
        summary: `OCR returned ${p.lines.length} bank lines; verification required`,
        actorEmail: "automation",
      });
    return true;
  });
  return NextResponse.json({ accepted: ok }, { status: ok ? 200 : 409 });
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
