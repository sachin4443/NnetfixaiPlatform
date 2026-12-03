"use client";
import { useEffect, useState } from "react";
import { UploadCloud, FileText } from "lucide-react";
import { mask } from "@/lib/finance-engine";
export type Submit = (
  action: string,
  data: unknown,
  extra?: Record<string, string | File>,
) => Promise<boolean>;
const formats = {
  statement: "date, narration, amount (or debit and credit)",
  vouchers: "date, vno, party, ledger, ref, amount",
  invoices: "date, gstin, no, taxable, igst, cgst, sgst, available",
};
function normalizeDate(v: unknown) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v ?? "").trim();
  return s.replace(/^(\d{2})[/-](\d{2})[/-](\d{4})$/, "$3-$2-$1");
}
const fyPeriod = (y: string) => {
  const s = Number(y.slice(0, 4));
  return { start: `${s}-04-01`, end: `${s + 1}-03-31` };
};
// Best-effort line parser for PDF statement text: a leading date, a trailing
// amount and the narration in between. Preview only — the authoritative
// extraction remains the OCR pipeline, and the server never posts PDF lines
// from this parse.
function parseStatementText(raw: string) {
  const out: Record<string, string>[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (out.length >= 1000) break;
    const t = line.trim();
    if (!t) continue;
    let date = "";
    let rest = t;
    const dmy = t.match(/^(\d{2})[/-](\d{2})[/-](\d{4})/);
    const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (dmy) {
      date = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
      rest = t.slice(dmy[0].length);
    } else if (iso) {
      date = `${iso[1]}-${iso[2]}-${iso[3]}`;
      rest = t.slice(iso[0].length);
    }
    if (!date) continue;
    const amounts = [
      ...rest.matchAll(
        /(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(Dr|Cr)?\b/gi,
      ),
    ];
    if (!amounts.length) continue;
    const last = amounts[amounts.length - 1];
    const value = Number(last[1].replace(/,/g, ""));
    if (!Number.isFinite(value) || !value) continue;
    const narration = rest
      .slice(0, last.index)
      .replace(/\s{2,}/g, " ")
      .trim();
    if (!narration) continue;
    out.push({
      date,
      narration: mask(narration),
      amount: (
        (last[2] || "").toLowerCase() === "dr" ? -value : value
      ).toFixed(2),
    });
  }
  return out;
}
export function Importer({
  kind,
  accounts,
  submit,
  busy,
  fy,
  companyName,
}: {
  kind: keyof typeof formats;
  accounts: { id: string; name: string; last4: string }[];
  submit: Submit;
  busy: boolean;
  fy: string;
  companyName: string;
}) {
  const [file, setFile] = useState<File>(),
    [rows, setRows] = useState<Record<string, string | boolean>[]>([]),
    [pdfRows, setPdfRows] = useState<Record<string, string>[]>([]),
    [error, setError] = useState(""),
    [account, setAccount] = useState(accounts[0]?.id || ""),
    [source, setSource] = useState("GSTR-2B"),
    [reading, setReading] = useState(false),
    [text, setText] = useState(""),
    [tab, setTab] = useState<"bank" | "ocr">("bank"),
    [period, setPeriod] = useState(() =>
      fy ? fyPeriod(fy) : { start: "", end: "" },
    );
  useEffect(() => {
    if (fy) setPeriod(fyPeriod(fy));
  }, [fy]);
  // Accounts arrive via SWR after mount; keep the selection valid so the
  // confirm button is not stuck on an empty account.
  useEffect(() => {
    if (accounts.length && !accounts.some((a) => a.id === account))
      setAccount(accounts[0].id);
  }, [accounts, account]);
  async function choose(f?: File) {
    setFile(undefined);
    setRows([]);
    setPdfRows([]);
    setText("");
    setTab("bank");
    setError("");
    if (!f) return;
    setReading(true);
    try {
      if (f.size > 3000000) throw Error("Maximum file size is 3 MB.");
      const ext = f.name.split(".").pop()?.toLowerCase();
      if (ext === "pdf" && kind === "statement") {
        const fd = new FormData();
        fd.set("file", f);
        const response = await fetch("/api/finance/pdf", {
          method: "POST",
          body: fd,
        });
        if (!response.ok)
          throw Error(
            "Unable to preview the PDF. Check that it is unlocked and under 3 MB.",
          );
        const extracted = String((await response.json()).text || "");
        setText(extracted);
        setPdfRows(parseStatementText(extracted));
        setFile(f);
        return;
      }
      let raw: Record<string, unknown>[];
      if (ext === "json" && kind === "invoices") {
        const j = JSON.parse(await f.text());
        if (Array.isArray(j)) raw = j;
        else {
          const b2b = j.data?.docdata?.b2b || j.docdata?.b2b;
          if (!Array.isArray(b2b))
            throw Error("Expected a GSTR-2B document with B2B invoices.");
          raw = b2b.flatMap((s) =>
            (s.inv || []).map((i: Record<string, unknown>) => ({
              gstin: s.ctin,
              no: i.inum,
              date: i.dt,
              taxable: i.txval,
              igst: i.igst || 0,
              cgst: i.cgst || 0,
              sgst: i.sgst || 0,
              available: i.itcavl === "Y",
            })),
          );
        }
      } else if (ext === "csv") {
        const { parse } = await import("csv-parse/browser/esm/sync");
        const csvText = await f.text();
        setText(csvText);
        raw = parse(csvText, {
          columns: true,
          bom: true,
          skip_empty_lines: true,
          trim: true,
        });
      } else if (ext === "xls" || ext === "xlsx") {
        const x = await import("xlsx");
        const wb = x.read(await f.arrayBuffer(), {
          cellDates: true,
          sheetRows: 1002,
        });
        raw = x.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
        setText(x.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]));
      } else throw Error("Unsupported file format.");
      if (!raw.length || raw.length > 1000)
        throw Error("Import between 1 and 1,000 rows per file.");
      const normalized = raw.map(
        (r, index): Record<string, string | boolean> => {
          const vals = Object.fromEntries(
            Object.entries(r).map(([k, v]) => [k.trim().toLowerCase(), v]),
          );
          const val = (k: string) => String(vals[k] ?? "").trim();
          const cash = (k: string) => val(k).replace(/[₹,\s]/g, "");
          const date = normalizeDate(vals.date);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
            throw Error(`Row ${index + 2}: use YYYY-MM-DD or DD/MM/YYYY.`);
          if (kind === "invoices")
            return {
              date,
              no: val("no"),
              gstin: val("gstin").toUpperCase(),
              taxable: cash("taxable"),
              igst: cash("igst"),
              cgst: cash("cgst"),
              sgst: cash("sgst"),
              available: ["true", "y", "yes", "1"].includes(
                val("available").toLowerCase(),
              ),
            };
          const amount =
            cash("amount") ||
            (cash("credit") || cash("debit")
              ? (Number(cash("credit")) - Number(cash("debit"))).toFixed(2)
              : "");
          if (!/^-?\d+(\.\d{1,2})?$/.test(amount))
            throw Error(`Row ${index + 2}: invalid signed amount.`);
          return kind === "statement"
            ? {
                date,
                amount,
                narration: mask(val("narration") || val("description")),
              }
            : {
                date,
                amount,
                vno: val("vno"),
                ref: val("ref"),
                party: val("party"),
                ledger: val("ledger"),
              };
        },
      );
      setRows(normalized as Record<string, string | boolean>[]);
      setFile(f);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to read file.");
    } finally {
      setReading(false);
    }
  }
  const outside =
      kind === "statement" && period.start && period.end
        ? rows.filter(
            (r) => String(r.date) < period.start || String(r.date) > period.end,
          ).length
        : 0,
    blocked = !fy
      ? "Select a financial year in the header before importing."
      : outside
        ? `${outside} row dates fall outside the statement period.`
        : "",
    reason =
      kind === "statement" && !blocked
        ? !accounts.length
          ? "Register a bank account for this company before importing."
          : !account
            ? "Select the bank account this statement belongs to."
            : !period.start || !period.end
              ? "Set the statement period start and end dates."
              : ""
        : "";
  const previewTable = (data: Record<string, string | boolean>[]) => (
    <div className="fin-scroll">
      <table>
        <thead>
          <tr>
            {Object.keys(data[0]).map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.slice(0, 8).map((r, i) => (
            <tr key={i}>
              {Object.entries(r).map(([k, v]) => (
                <td key={k}>
                  {k === "gstin" ? "••••" + String(v).slice(-4) : String(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <section className="fin-panel">
      <h3>
        {kind === "statement"
          ? "Import a bank statement"
          : kind === "vouchers"
            ? "Import Tally vouchers"
            : "Import invoice register"}
      </h3>
      <p>
        Company: <strong>{companyName || "—"}</strong> · Financial year:{" "}
        <strong>{fy ? "FY " + fy : "not selected"}</strong>
      </p>
      {kind === "statement" && (
        <div className="fin-grid">
          <label>
            Statement period start
            <input
              type="date"
              value={period.start}
              onChange={(e) => setPeriod({ ...period, start: e.target.value })}
            />
          </label>
          <label>
            Statement period end
            <input
              type="date"
              value={period.end}
              min={period.start || undefined}
              onChange={(e) => setPeriod({ ...period, end: e.target.value })}
            />
          </label>
        </div>
      )}
      {kind === "statement" && (
        <label>
          Bank account
          <select value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="">Select account</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.last4}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === "invoices" && (
        <label>
          Source
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option>GSTR-2B</option>
            <option>Purchase register</option>
          </select>
        </label>
      )}
      <label
        className="fin-drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!reading && !busy) void choose(e.dataTransfer.files[0]);
        }}
      >
        <UploadCloud />
        <strong>
          {reading
            ? "Reading file…"
            : file
              ? mask(file.name)
              : "Choose a file or drop it here"}
        </strong>
        <span>
          {kind === "statement" ? "PDF, " : kind === "invoices" ? "JSON, " : ""}
          Excel or CSV · up to 3 MB
        </span>
        <input
          type="file"
          disabled={reading || busy}
          accept={
            ".csv,.xlsx,.xls" +
            (kind === "statement"
              ? ",.pdf"
              : kind === "invoices"
                ? ",.json"
                : "")
          }
          onChange={(e) => void choose(e.target.files?.[0])}
        />
      </label>
      <p>
        Column headers: {formats[kind]}. Credits are positive; debits are
        negative.
      </p>
      {error && <p role="alert">{error}</p>}
      {file && (
        <>
          <h4>
            <FileText size={16} />{" "}
            {rows.length
              ? `${rows.length} rows · preview`
              : "PDF · private intake only"}
          </h4>
          {kind === "statement" && (
            <div className="fin-group" aria-label="Statement preview format">
              <button
                type="button"
                aria-current={tab === "bank"}
                onClick={() => setTab("bank")}
              >
                Bank format
              </button>
              <button
                type="button"
                aria-current={tab === "ocr"}
                onClick={() => setTab("ocr")}
              >
                OCR format
              </button>
            </div>
          )}
          {kind !== "statement" || tab === "bank" ? (
            rows.length ? (
              previewTable(rows)
            ) : pdfRows.length ? (
              <>
                <p>
                  Best-effort bank lines parsed from the PDF text · the OCR
                  pipeline produces the final extraction.
                </p>
                {previewTable(pdfRows)}
              </>
            ) : (
              <p>
                Original stored privately. No bank lines are posted
                automatically. Use OCR Processing for structured extraction.
              </p>
            )
          ) : (
            <details open>
              <summary>Extracted text · first three pages</summary>
              <pre>{text || "No readable text found."}</pre>
            </details>
          )}
          {blocked && <p role="alert">{blocked}</p>}
          {reason && <p role="alert">{reason}</p>}
          {kind === "statement" && !accounts.length && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                if (
                  await submit(
                    "account",
                    Object.fromEntries(new FormData(form)),
                  )
                )
                  form.reset();
              }}
            >
              <h4>Register a bank account</h4>
              <p>
                Required before the first import · your uploaded file stays
                while you add it.
              </p>
              <div className="fin-grid">
                <label>
                  Bank name
                  <input required name="name" maxLength={120} />
                </label>
                <label>
                  Last four digits
                  <input
                    name="last4"
                    required
                    pattern="[0-9]{4}"
                    maxLength={4}
                    inputMode="numeric"
                  />
                </label>
              </div>
              <button disabled={busy || reading} className="fin-primary">
                Add bank account
              </button>
            </form>
          )}
          <button
            className="fin-primary"
            disabled={
              busy ||
              reading ||
              !!blocked ||
              (kind === "statement" &&
                (!account || !period.start || !period.end))
            }
            onClick={async () => {
              if (
                await submit(
                  kind,
                  rows,
                  kind === "statement"
                    ? {
                        account,
                        file,
                        periodStart: period.start,
                        periodEnd: period.end,
                      }
                    : kind === "invoices"
                      ? { source }
                      : {},
                )
              ) {
                setFile(undefined);
                setRows([]);
                setPdfRows([]);
                setText("");
                setTab("bank");
              }
            }}
          >
            Confirm import
          </button>
        </>
      )}
    </section>
  );
}
