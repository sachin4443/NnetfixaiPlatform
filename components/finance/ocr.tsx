"use client";
import { useEffect, useRef, useState } from "react";
import {
  ScanText,
  Loader2,
  FileText,
  Download,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { Grid, rupees } from "./review";

export type OcrFile = {
  id: string;
  created: string;
  updated: string;
  format: string;
  status: string;
  account: string;
  fy: string;
  periodStart: string;
  periodEnd: string;
};
export type OcrLine = {
  id: string;
  date: string;
  narration: string;
  amount: string;
  statement: string;
};
export type Post = (
  action: string,
  data: unknown,
  extra?: Record<string, string | File>,
) => Promise<{ ok: boolean; message: string }>;

const READY = "Awaiting PDF extraction";
const DONE = "OCR imported · review required";
const isPending = (status: string) => status.startsWith("OCR pending ");

const stamp = (v: string) =>
  new Date(v).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const dateText = (v: string) => new Date(v).toLocaleDateString("en-IN");

function tone(status: string) {
  if (status === DONE) return "done";
  if (isPending(status)) return "pending";
  if (status === READY) return "ready";
  return "idle";
}

const csvCell = (v: string) => `"${String(v).replaceAll('"', '""')}"`;

function saveCsv(name: string, body: string[]) {
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + body.join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking immediately can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function OcrQueue({
  files,
  lines,
  accounts,
  company,
  gateway,
  post,
}: {
  files: OcrFile[];
  lines: OcrLine[];
  accounts: { id: string; name: string; last4: string }[];
  company: string;
  gateway: boolean;
  post: Post;
}) {
  const [working, setWorking] = useState("");
  const [feedback, setFeedback] = useState<{
    id: string;
    text: string;
    ok: boolean;
  } | null>(null);
  const [open, setOpen] = useState("");
  // Statuses from the previous poll, so a callback landing on its own is
  // announced instead of silently changing a pill somewhere off-screen.
  const seen = useRef<Map<string, string>>(new Map());
  const pdfs = files.filter((f) => f.format === "pdf");

  useEffect(() => {
    const previous = seen.current;
    // Idempotent: feedback only fires on a real status delta, so the extra runs
    // caused by SWR polling are harmless. The first pass just records a
    // baseline, which keeps a page load from announcing stale results.
    if (previous.size) {
      for (const f of pdfs) {
        const before = previous.get(f.id);
        if (!before || before === f.status) continue;
        if (f.status === DONE) {
          const count = lines.filter((l) => l.statement === f.id).length;
          setFeedback({
            id: f.id,
            ok: true,
            text: `OCR processing finished for ${f.id.slice(0, 8)} · ${count} bank line${count === 1 ? "" : "s"} extracted and ready to review below.`,
          });
          setOpen(f.id);
        } else if (isPending(before) && f.status === READY) {
          setFeedback({
            id: f.id,
            ok: false,
            text: `OCR dispatch for ${f.id.slice(0, 8)} was returned to the queue and did not produce a result.`,
          });
        }
      }
    }
    seen.current = new Map(pdfs.map((f) => [f.id, f.status]));
  }, [files, lines]);

  async function run(action: "ocr" | "ocr-reset", id: string) {
    if (working) return;
    setWorking(id);
    setFeedback(null);
    const result = await post(action, { id });
    setFeedback({ id, text: result.message, ok: result.ok });
    setWorking("");
    if (result.ok && action === "ocr-reset") setOpen("");
  }

  if (!pdfs.length)
    return (
      <section className="fin-panel">
        <div className="fin-sect">
          <h3>
            <ScanText size={16} /> OCR processing
          </h3>
          <small>PDF intake queue</small>
        </div>
        <p>
          No PDF statements are stored for this company and financial year yet.
          Upload a bank statement as a PDF and it appears here for extraction.
        </p>
      </section>
    );

  return (
    <section className="fin-panel">
      <div className="fin-sect">
        <h3>
          <ScanText size={16} /> OCR processing
        </h3>
        <small>{pdfs.length} PDF statement{pdfs.length === 1 ? "" : "s"}</small>
      </div>
      <p>
        Sending a PDF transfers the private original to your configured
        n8n/PaddleOCR worker for text extraction only — not AI analysis. Results
        arrive through the signed callback and are listed per statement below.
      </p>
      <p
        className="fin-note"
        data-tone={gateway ? "done" : "warn"}
        role={gateway ? "status" : "alert"}
      >
        {gateway ? (
          <>
            <CheckCircle2 size={15} /> OCR gateway configured · dispatch is
            available.
          </>
        ) : (
          <>
            <AlertTriangle size={15} /> OCR gateway not configured · set{" "}
            <code>N8N_BASE_URL</code> and <code>N8N_WEBHOOK_SECRET</code> in
            Vars, then reload. Until then sending a PDF returns an error and
            nothing is dispatched.
          </>
        )}
      </p>

      <div className="fin-queue">
        {pdfs.map((f) => {
          const extracted = lines
            .filter((l) => l.statement === f.id)
            .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
          const pending = isPending(f.status);
          const busy = working === f.id;
          const note = feedback?.id === f.id ? feedback : null;
          const credit = extracted.reduce(
            (s, l) => s + Math.max(0, Number(l.amount)),
            0,
          );
          const debit = extracted.reduce(
            (s, l) => s + Math.max(0, -Number(l.amount)),
            0,
          );
          return (
            <article className="fin-card" key={f.id}>
              <div className="fin-sect">
                <h4>
                  <FileText size={15} /> Statement {f.id.slice(0, 8)}
                </h4>
                <span className="fin-pill" data-tone={tone(f.status)}>
                  {pending ? "OCR in progress" : f.status}
                </span>
              </div>
              <p className="fin-meta">
                Uploaded {stamp(f.created)} · FY {f.fy} · {dateText(f.periodStart)}{" "}
                – {dateText(f.periodEnd)} ·{" "}
                {accounts.find((a) => a.id === f.account)?.name || "Bank account"}{" "}
                · {f.format.toUpperCase()}
                {pending && f.updated ? ` · sent ${stamp(f.updated)}` : ""}
              </p>

              <div className="fin-actions">
                {f.status === READY && (
                  <button
                    className="fin-primary"
                    disabled={busy || Boolean(working)}
                    onClick={() => void run("ocr", f.id)}
                  >
                    {busy ? (
                      <>
                        <Loader2 size={15} className="fin-spin" /> Sending PDF to
                        OCR…
                      </>
                    ) : (
                      <>
                        <ScanText size={15} /> Send PDF to OCR
                      </>
                    )}
                  </button>
                )}
                {pending && (
                  <button
                    disabled={busy || Boolean(working)}
                    onClick={() => void run("ocr-reset", f.id)}
                  >
                    {busy ? (
                      <>
                        <Loader2 size={15} className="fin-spin" /> Clearing…
                      </>
                    ) : (
                      <>
                        <RotateCcw size={15} /> Clear stuck dispatch
                      </>
                    )}
                  </button>
                )}
                <a
                  className="fin-button"
                  href={`/api/finance/file/${f.id}?company=${encodeURIComponent(company)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <FileText size={15} /> View original file
                </a>
                {extracted.length > 0 && (
                  <>
                    <button
                      aria-expanded={open === f.id}
                      onClick={() => setOpen(open === f.id ? "" : f.id)}
                    >
                      {open === f.id
                        ? "Hide OCR result"
                        : `View OCR result · ${extracted.length} line${extracted.length === 1 ? "" : "s"}`}
                    </button>
                    <button
                      onClick={() =>
                        saveCsv(`ocr-statement-${f.id.slice(0, 8)}-${f.fy}.csv`, [
                          "date,narration,amount",
                          ...extracted.map((l) =>
                            [csvCell(l.date), csvCell(l.narration), csvCell(l.amount)].join(","),
                          ),
                        ])
                      }
                    >
                      <Download size={15} /> Download CSV
                    </button>
                  </>
                )}
              </div>

              {note && (
                <p
                  className="fin-note"
                  data-tone={note.ok ? "done" : "warn"}
                  role={note.ok ? "status" : "alert"}
                >
                  {note.ok ? (
                    <CheckCircle2 size={15} />
                  ) : (
                    <AlertTriangle size={15} />
                  )}
                  {note.text}
                </p>
              )}

              {f.status === DONE && extracted.length === 0 && (
                <p className="fin-note" data-tone="warn" role="alert">
                  <AlertTriangle size={15} /> The gateway reported this
                  statement as processed, but no bank lines were stored. Check
                  the callback payload.
                </p>
              )}

              {open === f.id && extracted.length > 0 && (
                <div className="fin-result">
                  <div className="fin-sect">
                    <small>OCR extraction · readable format</small>
                    <span className="fin-meta">
                      {extracted.length} lines · credits {rupees(credit)} ·
                      debits {rupees(debit)} · net {rupees(credit - debit)}
                    </span>
                  </div>
                  <Grid
                    headers={["#", "Date", "Narration", "Withdrawal (Dr)", "Deposit (Cr)"]}
                    empty="No extracted lines for this statement."
                    rows={extracted.slice(0, 200).map((l, i) => [
                      String(i + 1),
                      dateText(l.date),
                      l.narration,
                      Number(l.amount) < 0 ? rupees(-Number(l.amount)) : "—",
                      Number(l.amount) > 0 ? rupees(Number(l.amount)) : "—",
                    ])}
                  />
                  {extracted.length > 200 && (
                    <p>
                      Showing the first 200 of {extracted.length} lines. Download
                      the CSV for the complete extraction.
                    </p>
                  )}
                  <p>
                    Extracted text is evidence for review, not a posted ledger.
                    Verify amounts against the original before reconciling.
                  </p>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
