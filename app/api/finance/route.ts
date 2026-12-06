import { NextResponse } from "next/server";
import { and, desc, eq, inArray, like } from "drizzle-orm";
import { sendWorkflow } from "@/lib/finance-gateway";
import { put, del, get as readPrivate } from '@/lib/storage';
import { createHash, createHmac, randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db/index";
import {
  organizationMasterCompanies as companies,
  organizationMasterSectionTables as sections,
  organizationMasterAuditLogs as log,
} from "@/lib/db/schema";
import {
  statements,
  lines,
  profiles,
  vouchers,
  matches,
  invoices,
} from "@/lib/db/finance";
import { apiAuthError, requireApiUser } from "@/lib/require-api-user";
import { reconcile, mask, financeGroups } from "@/lib/finance-engine";
import { readPdfStatement, SCANNED_PDF_MESSAGE } from "@/lib/finance/statement-pdf";
import { tallyVouchersFor } from "@/lib/finance/tally-vouchers";
import { withTenant } from '@/lib/db/tenant-context'
import { activeGroupId } from '@/lib/groups/business-groups'
const banks = sections.banking,
  fail = (error: string, status = 400) =>
    NextResponse.json({ error }, { status });
const uuid = z.string().uuid(),
  short = z.string().trim().min(1).max(120),
  money = z.string().regex(/^-?\d{1,13}(\.\d{1,2})?$/),
  day = z.iso.date(),
  rows = <T extends z.ZodType>(schema: T) => z.array(schema).min(1).max(5000);
const lineInput = z.object({
  date: day,
  narration: z.string().trim().min(1).max(600).transform(mask),
  amount: money,
});
const voucherInput = z.object({
  date: day,
  vno: short,
  amount: money,
  party: short.transform(mask),
  ledger: short.transform(mask),
  ref: z.string().max(120).transform(mask),
});
const invoiceInput = z.object({
  date: day,
  gstin: z.string().regex(/^[0-9]{2}[A-Z0-9]{13}$/),
  no: short,
  taxable: money,
  igst: money,
  cgst: money,
  sgst: money,
  available: z.boolean(),
});
async function companyFor(owner: string, id: string) {
  if (!uuid.safeParse(id).success) return;
  const [c] = await db
    .select({ id: companies.id, name: companies.legalName })
    .from(companies)
    .where(and(eq(companies.ownerUserId, owner), eq(companies.id, id)));
  return c;
}
export const maxDuration = 300;
const PDF_DONE = "OCR imported · review required";
const ocrGatewayConfigured = () =>
  Boolean(process.env.N8N_BASE_URL && process.env.N8N_WEBHOOK_SECRET);
const scoped = (
  t:
    | typeof lines
    | typeof profiles
    | typeof statements
    | typeof vouchers
    | typeof invoices
    | typeof matches,
  o: string,
  c: string,
) => and(eq(t.owner, o), eq(t.company, c));
async function handleGET(req: Request) {
  const user = await requireApiUser(req);
  if (!user) return apiAuthError(req);
  const url = new URL(req.url),
    id = url.searchParams.get("company"),
    fy = url.searchParams.get("fy") || "";
  if (!id) {
    const groupId = await activeGroupId(req, user.id);
    return NextResponse.json(
      await db
        .select({ id: companies.id, name: companies.legalName })
        .from(companies)
        .where(groupId ? and(eq(companies.ownerUserId, user.id), eq(companies.businessGroupId, groupId)) : eq(companies.ownerUserId, user.id))
        .orderBy(companies.legalName),
    );
  }
  if (!(await companyFor(user.id, id)))
    return fail("Company unavailable.", 404);
  const o = user.id;
  const [accounts, files, transactions, settings, entries, documents, audit] =
    await Promise.all([
      db
        .select({ id: banks.id, name: banks.title, data: banks.data })
        .from(banks)
        .where(and(eq(banks.ownerUserId, o), eq(banks.organizationId, id))),
      db
        .select({
          id: statements.id,
          account: statements.account,
          format: statements.format,
          status: statements.status,
          fy: statements.fy,
          periodStart: statements.periodStart,
          periodEnd: statements.periodEnd,
          created: statements.created,
          updated: statements.updated,
        })
        .from(statements)
        .where(
          and(scoped(statements, o, id), fy ? eq(statements.fy, fy) : undefined),
        )
        .orderBy(desc(statements.created))
        .limit(100),
      db
        .select({
          id: lines.id,
          date: lines.date,
          narration: lines.narration,
          amount: lines.amount,
          statement: lines.statement,
          matchId: matches.id,
          score: matches.score,
          status: matches.status,
          vno: vouchers.vno,
        })
        .from(lines)
        .leftJoin(matches, eq(matches.line, lines.id))
        .leftJoin(
          vouchers,
          and(eq(matches.voucher, vouchers.id), scoped(vouchers, o, id)),
        )
        .where(and(scoped(lines, o, id), fy ? eq(lines.fy, fy) : undefined))
        .orderBy(desc(lines.date), lines.id)
        .limit(1000),
      db
        .select({ provider: profiles.provider, settings: profiles.settings })
        .from(profiles)
        .where(scoped(profiles, o, id)),
      db
        .select()
        .from(vouchers)
        .where(and(scoped(vouchers, o, id), fy ? eq(vouchers.fy, fy) : undefined))
        .orderBy(desc(vouchers.date))
        .limit(1000),
      db
        .select()
        .from(invoices)
        .where(
          and(scoped(invoices, o, id), fy ? eq(invoices.fy, fy) : undefined),
        )
        .orderBy(desc(invoices.date))
        .limit(1000),
      db
        .select({
          action: log.action,
          summary: log.summary,
          created: log.createdAt,
        })
        .from(log)
        .where(
          and(
            eq(log.ownerUserId, o),
            eq(log.organizationId, id),
            eq(log.sectionKey, "finance"),
          ),
        )
        .orderBy(desc(log.createdAt))
        .limit(100),
    ]);
  return NextResponse.json(
    {
      accounts: accounts
        .filter((b) => b.data.recordCategory !== "Loan facility")
        .map((b) => ({
          id: b.id,
          name: mask(b.name),
          last4: String(b.data.accountNumberLast4 || "").slice(-4),
        })),
      files,
      transactions,
      settings,
      entries,
      documents,
      audit,
      // Reported honestly so the OCR queue can show a real setup state instead
      // of implying a worker is connected when it is not.
      gateway: { configured: ocrGatewayConfigured() },
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
// Server-side CSRF origin allowlist. APP_ORIGIN (comma-separated), the app's
// own BETTER_AUTH_URL and TRUSTED_ORIGINS are trusted unconditionally. The
// x-forwarded-host self-origin comparison is client-influenced, so it is only
// consulted when no APP_ORIGIN allowlist is configured.
const ALLOWED_ORIGINS = new Set(
  [
    ...(process.env.APP_ORIGIN ?? "").split(",").map((entry) => entry.trim()),
    ...(process.env.TRUSTED_ORIGINS ?? "").split(",").map((entry) => entry.trim()),
    process.env.BETTER_AUTH_URL,
    ...(process.env.NODE_ENV === "development" ? ["http://localhost:3000"] : []),
  ]
    .filter(Boolean)
    .map((entry) => {
      try {
        return new URL(entry as string).origin;
      } catch {
        return null;
      }
    })
    .filter((entry): entry is string => Boolean(entry)),
);

function isAllowedOrigin(origin: string, req: Request): boolean {
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (process.env.APP_ORIGIN) return false;
  const forwardedHost = req.headers.get("x-forwarded-host");
  const selfOrigin = forwardedHost
    ? `${req.headers.get("x-forwarded-proto") || "https"}://${forwardedHost}`
    : new URL(req.url).origin;
  return origin === selfOrigin || origin === new URL(req.url).origin;
}

async function handlePOST(req: Request) {
  const user = await requireApiUser(req);
  if (!user) return apiAuthError(req);
  const origin = req.headers.get("origin");
  if (origin && !isAllowedOrigin(origin, req)) return fail("Origin not allowed.", 403);
  if (Number(req.headers.get("content-length")) > 6_000_000)
    return fail("Request too large.", 413);
  let blob: string | undefined;
  try {
    const form = await req.formData(),
      get = (s: string) => String(form.get(s) || ""),
      company = get("company"),
      owner = user.id,
      c = await companyFor(owner, company);
    if (!c) return fail("Company unavailable.", 404);
    const action = get("action"),
      scope = { company, owner };
    let summary = "";
    const data = JSON.parse(get("data") || "{}");
    if (action === "ping") {
      const provider = z
        .enum(financeGroups.Settings as [string, ...string[]])
        .parse(data.provider);
      const [profile] = await db
        .select()
        .from(profiles)
        .where(
          and(
            scoped(profiles, owner, company),
            eq(profiles.provider, provider),
          ),
        );
      if (!profile) return fail("Save this provider profile before testing.");
      try {
        await sendWorkflow("ping", {
          provider,
          nonce: randomUUID(),
          company,
          settings: profile.settings,
        });
        return NextResponse.json({
          message: "The gateway confirmed this provider test.",
        });
      } catch (e) {
        return fail(
          e instanceof Error && e.message.startsWith("Automation gateway")
            ? e.message
            : "Provider test failed or returned an invalid response.",
          503,
        );
      }
    }
    if (action === "ocr") {
      const id = uuid.parse(data.id);
      // 1. Read the PDF's text layer inside the portal (bank e-statements).
      const [waiting] = await db
        .select({ path: statements.path, fy: statements.fy, ps: statements.periodStart, pe: statements.periodEnd })
        .from(statements)
        .where(and(scoped(statements, owner, company), eq(statements.id, id), eq(statements.status, "Awaiting PDF extraction")));
      if (!waiting)
        return fail("This statement is not waiting for extraction. It has already been read, or no PDF is stored for it.", 409);
      let pdf: Awaited<ReturnType<typeof readPdfStatement>>;
      try {
        const f = await readPrivate(waiting.path, { access: "private" });
        if (!f?.stream) throw Error("no file");
        pdf = await readPdfStatement(new Uint8Array(await new Response(f.stream).arrayBuffer()));
      } catch {
        return fail("The stored PDF could not be read (missing, damaged or password-protected). Upload an unlocked copy.", 422);
      }
      if (pdf.rows.length) {
        const inside = pdf.rows.filter((r) => r.date >= waiting.ps && r.date <= waiting.pe);
        const outside = pdf.rows.length - inside.length;
        if (!inside.length)
          return fail(`None of the ${pdf.rows.length} lines read from the PDF fall in the statement period (${waiting.ps} to ${waiting.pe}). Edit the statement record's period and read it again.`);
        const result = await db.transaction(async (tx) => {
          const [locked] = await tx
            .update(statements)
            .set({ status: PDF_DONE, updated: new Date() })
            .where(and(scoped(statements, owner, company), eq(statements.id, id), eq(statements.status, "Awaiting PDF extraction")))
            .returning({ id: statements.id });
          if (!locked) return null;
          await tx.insert(lines).values(inside.map((r) => ({ date: r.date, narration: r.narration, amount: r.amount, ...scope, fy: waiting.fy, statement: id })));
          const text = `PDF read in the portal · ${inside.length} bank lines saved${outside ? ` · ${outside} outside the statement period left out` : ""}${pdf.warnings.length ? ` · ${pdf.warnings.length} warning(s)` : ""}`;
          await tx.insert(log).values({ ownerUserId: owner, organizationId: company, sectionKey: "finance", recordId: id, action, summary: text, actorEmail: user.email });
          return text;
        });
        if (!result) return fail("This statement was read meanwhile.", 409);
        return NextResponse.json({ id, lines: inside.length, warnings: pdf.warnings, message: [result, ...pdf.warnings].join(" ") });
      }
      // 2. Nothing read, even with OCR: the outside OCR gateway is the last resort.
      if (!ocrGatewayConfigured())
        return fail(pdf.scanned ? SCANNED_PDF_MESSAGE : "No bank lines could be found in this PDF. Upload the statement as Excel or CSV instead.", 422);
      const job = randomUUID();
      const [s] = await db
        .update(statements)
        .set({ status: "OCR pending " + job, updated: new Date() })
        .where(
          and(
            scoped(statements, owner, company),
            eq(statements.id, id),
            eq(statements.status, "Awaiting PDF extraction"),
          ),
        )
        .returning({ path: statements.path });
      if (!s)
        return fail(
          "This statement is not waiting for extraction. It has already been sent to OCR, or no PDF is stored for it.",
          409,
        );
      // Returns the row to the queue so a failed dispatch is always retryable.
      const release = () =>
        db
          .update(statements)
          .set({ status: "Awaiting PDF extraction", updated: new Date() })
          .where(
            and(
              scoped(statements, owner, company),
              eq(statements.id, id),
              eq(statements.status, "OCR pending " + job),
            ),
          );
      let content: string;
      try {
        const f = await readPrivate(s.path, { access: "private" });
        if (!f?.stream) throw Error("The private store returned no file.");
        content = Buffer.from(
          await new Response(f.stream).arrayBuffer(),
        ).toString("base64");
      } catch (e) {
        console.log("[v0] OCR blob read failed", id, e);
        await release();
        return fail(
          "The stored PDF could not be read from private storage, so nothing was dispatched. Re-upload the statement.",
          502,
        );
      }
      try {
        await sendWorkflow("bank-upload", {
          owner,
          company,
          statement: id,
          job,
          fileBase64: content,
          mode: "extract-only",
          allowModel: false,
        });
      } catch (e) {
        console.log("[v0] OCR dispatch rejected", id, e);
        await release();
        const reason =
          e instanceof Error && e.message.startsWith("Automation gateway")
            ? e.message
            : "The OCR gateway did not accept the PDF.";
        return fail(
          `${reason} Nothing was dispatched; the statement is still waiting for extraction.`,
          503,
        );
      }
      return NextResponse.json({
        id,
        message:
          "PDF sent to the OCR gateway. Extracted lines appear here once the signed callback arrives.",
      });
    }
    if (action === "ocr-reset") {
      const id = uuid.parse(data.id);
      // Safe without a cooldown: the callback only writes lines while the row
      // still carries its exact "OCR pending <job>" status, so clearing a
      // dispatch can never duplicate an in-flight result.
      const [s] = await db
        .update(statements)
        .set({ status: "Awaiting PDF extraction", updated: new Date() })
        .where(
          and(
            scoped(statements, owner, company),
            eq(statements.id, id),
            like(statements.status, "OCR pending %"),
          ),
        )
        .returning({ id: statements.id });
      if (!s)
        return fail(
          "This statement is not waiting on an OCR dispatch, so there is nothing to clear.",
          409,
        );
      summary = "OCR dispatch cleared; statement returned to the extraction queue";
      await db.insert(log).values({
        ownerUserId: owner,
        organizationId: company,
        sectionKey: "finance",
        recordId: id,
        action,
        summary,
        actorEmail: user.email,
      });
      return NextResponse.json({
        id,
        message:
          "OCR dispatch cleared. The PDF is waiting for extraction again and can be re-sent.",
      });
    }
    const work = async () =>
      db.transaction(async (tx) => {
        if (action === "account") {
          const { name, last4 } = z
            .object({ name: short, last4: z.string().regex(/^\d{4}$/) })
            .parse(data);
          await tx
            .insert(banks)
            .values({
              organizationId: company,
              ownerUserId: owner,
              title: mask(name),
              status: "Active",
              data: {
                bankName: mask(name),
                accountNumberLast4: last4,
                recordCategory: "Bank account",
                accountType: "Current account",
                status: "Active",
              },
              searchText: mask(name),
            });
          summary = "Bank account registered";
        } else if (action === "profile") {
          const p = z
            .object({
              provider: z.enum(financeGroups.Settings as [string, ...string[]]),
              companyName: z.string().max(120),
              host: z
                .string()
                .max(200)
                .regex(/^[\w.-]*$/),
              port: z.string().regex(/^$|^[0-9]{1,5}$/),
              ledger: z.string().max(120),
              fy: z.string().regex(/^\d{4}-\d{2}$/),
              mode: z.enum(["Read only", "Assisted"]),
            })
            .parse(data);
          if (+p.port > 65535) throw Error("Port must be below 65536.");
          const { provider, ...settings } = p;
          await tx
            .insert(profiles)
            .values({ ...scope, provider, settings })
            .onConflictDoUpdate({
              target: [profiles.owner, profiles.company, profiles.provider],
              set: { settings },
            });
          summary = provider + " settings saved; connection not verified";
        } else if (action === "statement") {
          const account = uuid.parse(get("account")),
            year = get("fy");
          if (!/^\d{4}-\d{2}$/.test(year))
            throw Error("Financial year is required for imports.");
          const ps = get("periodStart"),
            pe = get("periodEnd");
          if (!day.safeParse(ps).success || !day.safeParse(pe).success)
            throw Error("Statement period start and end dates are required.");
          if (ps > pe)
            throw Error("Statement period start must be before its end.");
          const [b] = await tx
            .select({ id: banks.id })
            .from(banks)
            .where(
              and(
                eq(banks.ownerUserId, owner),
                eq(banks.organizationId, company),
                eq(banks.id, account),
              ),
            );
          if (!b) throw Error("Select a bank account for this company.");
          const file = form.get("file");
          if (!(file instanceof File) || file.size > 3_000_000 || !file.size)
            throw Error("Choose a file under 3 MB.");
          const format = file.name.split(".").pop()?.toLowerCase() || "";
          if (!["pdf", "csv", "xlsx", "xls"].includes(format))
            throw Error("Unsupported file format.");
          const buf = Buffer.from(await file.arrayBuffer());
          if (format === "pdf" && buf.subarray(0, 5).toString() !== "%PDF-")
            throw Error("Invalid PDF.");
          let pdfNote = "";
          let items: z.infer<typeof lineInput>[] = [];
          if (format === "pdf") {
            let pdf: Awaited<ReturnType<typeof readPdfStatement>> | null = null;
            try { pdf = await readPdfStatement(new Uint8Array(buf)); } catch { pdf = null; }
            if (!pdf) throw Error("Invalid PDF: it could not be read. Check whether it is password-protected.");
            items = pdf.rows.map((r) => lineInput.parse({ date: r.date, narration: r.narration, amount: r.amount }));
            pdfNote = pdf.scanned && !items.length ? " · scanned PDF: no lines could be read, kept for OCR" : pdf.scanned ? ` · scanned PDF read with OCR (confidence ${pdf.ocrConfidence ?? 0}%): check the lines` : items.length ? ` · read from the PDF${pdf.warnings.length ? ` (${pdf.warnings.length} warning(s))` : ""}` : " · no bank lines found in the PDF";
          } else items = rows(lineInput).parse(data);
          const outside = items.filter((x) => x.date < ps || x.date > pe).length;
          if (outside)
            throw Error(
              `Line dates fall outside the statement period (${outside} rows). Set the period to cover every line.`,
            );
          const digest = createHash("sha256").update(buf).digest("hex");
          const path = `finance/${company}/${randomUUID()}.${format}`;
          const [st] = await tx
            .insert(statements)
            .values({
              ...scope,
              account,
              format,
              digest,
              path,
              fy: year,
              periodStart: ps,
              periodEnd: pe,
              status: items.length ? (format === "pdf" ? PDF_DONE : "Imported") : "Awaiting PDF extraction",
            })
            .onConflictDoNothing()
            .returning({ id: statements.id });
          if (!st) throw Error("This statement has already been uploaded.");
          blob = (
            await put(path, buf, {
              access: "private",
              contentType: "application/octet-stream",
            })
          ).url;
          if (items.length)
            await tx
              .insert(lines)
              .values(
                items.map((x) => ({
                  ...x,
                  ...scope,
                  fy: year,
                  statement: st.id,
                })),
              );
          summary = `Statement stored privately · FY ${year} · ${items.length} lines imported${pdfNote}`;
        } else if (action === "statement-update") {
          const sid = uuid.parse(data.id),
            year = get("fy");
          if (!/^\d{4}-\d{2}$/.test(year))
            throw Error("Financial year is required for imports.");
          const ps = get("periodStart"),
            pe = get("periodEnd");
          if (!day.safeParse(ps).success || !day.safeParse(pe).success)
            throw Error("Statement period start and end dates are required.");
          if (ps > pe)
            throw Error("Statement period start must be before its end.");
          const account = data.account ? uuid.parse(data.account) : "";
          if (account) {
            const [b] = await tx
              .select({ id: banks.id })
              .from(banks)
              .where(
                and(
                  eq(banks.ownerUserId, owner),
                  eq(banks.organizationId, company),
                  eq(banks.id, account),
                ),
              );
            if (!b) throw Error("Select a bank account for this company.");
          }
          const existing = await tx
            .select({ date: lines.date })
            .from(lines)
            .where(
              and(scoped(lines, owner, company), eq(lines.statement, sid)),
            ),
            outside = existing.filter(
              (l) => l.date < ps || l.date > pe,
            ).length;
          if (outside)
            throw Error(
              `Line dates fall outside the new statement period (${outside} rows).`,
            );
          const [st] = await tx
            .update(statements)
            .set({
              fy: year,
              periodStart: ps,
              periodEnd: pe,
              updated: new Date(),
              ...(account ? { account } : {}),
            })
            .where(
              and(scoped(statements, owner, company), eq(statements.id, sid)),
            )
            .returning({ id: statements.id });
          if (!st) throw Error("Statement record unavailable for editing.");
          if (existing.length)
            await tx
              .update(lines)
              .set({ fy: year })
              .where(
                and(scoped(lines, owner, company), eq(lines.statement, sid)),
              );
          summary = `Statement record updated · FY ${year} · period ${ps} to ${pe}`;
        } else if (action === "vouchers") {
          const year = get("fy");
          if (!/^\d{4}-\d{2}$/.test(year))
            throw Error("Financial year is required for imports.");
          const v = rows(voucherInput).parse(data);
          const inserted = await tx
            .insert(vouchers)
            .values(v.map((x) => ({ ...x, ...scope, fy: year })))
            .onConflictDoNothing()
            .returning({ id: vouchers.id });
          summary = `Imported ${inserted.length} vouchers · FY ${year}`;
        } else if (action === "invoices") {
          const source = z
            .enum(["GSTR-2B", "Purchase register"])
            .parse(get("source"));
          const year = get("fy");
          if (!/^\d{4}-\d{2}$/.test(year))
            throw Error("Financial year is required for imports.");
          const inv = rows(invoiceInput).parse(data);
          const inserted = await tx
            .insert(invoices)
            .values(
              inv.map((x) => ({
                ...x,
                ...scope,
                fy: year,
                source,
                no: x.no.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                gstin: createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
                  .update(company + x.gstin)
                  .digest("hex"),
              })),
            )
            .onConflictDoNothing()
            .returning({ id: invoices.id });
          summary = `Imported ${inserted.length} invoices from ${source} · FY ${year}`;
        } else if (action === "match") {
          const year = get("fy");
          // Vouchers synced from Tally for this company join the imported ones.
          const fromTally = await tallyVouchersFor(owner, company, year || undefined);
          let tallyAdded = 0;
          for (let i = 0; i < fromTally.length; i += 500) {
            const added = await tx
              .insert(vouchers)
              .values(fromTally.slice(i, i + 500).map((x) => ({ ...x, ...scope })))
              .onConflictDoNothing()
              .returning({ id: vouchers.id });
            tallyAdded += added.length;
          }
          const l = await tx
              .select()
              .from(lines)
              .where(and(scoped(lines, owner, company), year ? eq(lines.fy, year) : undefined))
              .orderBy(lines.id)
              .limit(5001),
            v = await tx
              .select()
              .from(vouchers)
              .where(and(scoped(vouchers, owner, company), year ? eq(vouchers.fy, year) : undefined))
              .orderBy(vouchers.id)
              .limit(5001);
          if (l.length > 5000 || v.length > 5000)
            throw Error(
              "This run supports up to 5,000 bank lines and 5,000 vouchers. Choose one financial year in the header.",
            );
          if (!l.length)
            throw Error(`Import bank lines first: no bank statement lines${year ? ` for FY ${year}` : ""} yet (Banking → Statement Upload).`);
          if (!v.length)
            throw Error(`Import book vouchers first: no vouchers${year ? ` for FY ${year}` : ""} yet. Import a Tally voucher file here, or link a Tally connection to this company in Integrations → Tally and sync it.`);
          const existing = await tx
            .select({ line: matches.line, voucher: matches.voucher })
            .from(matches)
            .where(
              inArray(
                matches.line,
                l.map((x) => x.id),
              ),
            );
          const candidates = reconcile(
            l.filter((x) => !existing.some((m) => m.line === x.id)),
            v.filter((x) => !existing.some((m) => m.voucher === x.id)),
            c.name,
          );
          const inserted = candidates.length
            ? await tx
                .insert(matches)
                .values(
                  candidates.map((x) => ({
                    ...x,
                    ...scope,
                    score: x.score.toFixed(5),
                    status: x.score >= 0.8 ? "Cleared" : "Probable",
                  })),
                )
                .onConflictDoNothing()
                .returning({ id: matches.id })
            : [];
          const open = l.length - existing.length - inserted.length;
          summary = `Reconciliation completed · ${inserted.length} new matches · ${Math.max(0, open)} bank lines still unmatched${tallyAdded ? ` · ${tallyAdded} vouchers taken from Tally` : ""}`;
        } else if (action === "approve") {
          const [m] = await tx
            .update(matches)
            .set({
              approvedBy: owner,
              approvedAt: new Date(),
              status: "Approved",
            })
            .where(
              and(
                eq(matches.id, uuid.parse(data.id)),
                eq(matches.status, "Probable"),
                scoped(matches, owner, company),
              ),
            )
            .returning({ id: matches.id });
          if (!m) throw Error("Match unavailable for approval.");
          summary = "Match approved internally; no Tally write performed";
        } else if (action === "reject") {
          // Takes back a suggested match so the line and voucher can match again.
          const [m] = await tx
            .delete(matches)
            .where(
              and(
                eq(matches.id, uuid.parse(data.id)),
                inArray(matches.status, ["Probable", "Cleared"]),
                scoped(matches, owner, company),
              ),
            )
            .returning({ id: matches.id });
          if (!m) throw Error("Match unavailable: approved matches cannot be rejected.");
          summary = "Suggested match rejected; line returned to unreconciled";
        } else if (action === "statement-delete") {
          const sid = uuid.parse(data.id);
          const own = await tx
            .select({ id: lines.id })
            .from(lines)
            .where(and(scoped(lines, owner, company), eq(lines.statement, sid)));
          const approved = own.length
            ? await tx
                .select({ id: matches.id })
                .from(matches)
                .where(and(scoped(matches, owner, company), inArray(matches.line, own.map((x) => x.id)), eq(matches.status, "Approved")))
                .limit(1)
            : [];
          if (approved.length)
            throw Error("This statement has approved matches. It cannot be deleted.");
          if (own.length) {
            await tx.delete(matches).where(and(scoped(matches, owner, company), inArray(matches.line, own.map((x) => x.id))));
            await tx.delete(lines).where(and(scoped(lines, owner, company), eq(lines.statement, sid)));
          }
          const [st] = await tx
            .delete(statements)
            .where(and(scoped(statements, owner, company), eq(statements.id, sid)))
            .returning({ path: statements.path });
          if (!st) throw Error("Statement record unavailable for deleting.");
          await del(st.path).catch(() => {});
          summary = `Statement deleted with its ${own.length} bank lines`;
        } else throw Error("Unknown operation.");
        await tx
          .insert(log)
          .values({
            ownerUserId: owner,
            organizationId: company,
            sectionKey: "finance",
            action,
            summary,
            actorEmail: user.email,
          });
        return summary;
      });
    return NextResponse.json({ message: await work() });
  } catch (e) {
    if (blob) await del(blob).catch(() => {});
    const message =
      e instanceof z.ZodError
        ? "Check the file columns, dates, amounts and required fields."
        : e instanceof Error &&
            /^(Select|Choose|Unsupported|Invalid PDF|This |Import |Match unavailable|Port must|Financial year|Statement period|Statement record|Line dates|None of|Match unavailable)/.test(
              e.message,
            )
          ? e.message
          : "Operation failed. Check the file format and private storage configuration.";
    return fail(message);
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
