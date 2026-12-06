"use client";
import { useEffect, useState } from "react";
import { UploadCloud, FileText } from "lucide-react";
import { mask } from "@/lib/finance-engine";
import { parseDateAtStart } from "@/lib/finance/statement-parser";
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
// Excel serial day numbers count from 1899-12-30 (no time zone involved).
function serialDate(n: number) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
  return d.toISOString().slice(0, 10);
}
function normalizeDate(v: unknown) {
  if (typeof v === "number" && v > 20000 && v < 80000) return serialDate(v);
  const s = String(v ?? "").trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) return serialDate(Number(s));
  return parseDateAtStart(s)?.iso ?? s;
}
const key = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");
// Column names used by bank and Tally exports, per field.
const ALIASES: Record<string, string[]> = {
  date: ["date", "txndate", "transactiondate", "trandate", "postdate", "postingdate", "valuedate", "voucherdate", "invoicedate", "bookdate"],
  narration: ["narration", "description", "particulars", "details", "remarks", "transactiondetails", "transactionremarks"],
  amount: ["amount", "amountinr", "netamount", "transactionamount"],
  debit: ["debit", "debitamount", "withdrawal", "withdrawalamt", "withdrawalamount", "withdrawals", "dr", "debitamt", "paidout"],
  credit: ["credit", "creditamount", "deposit", "depositamt", "depositamount", "deposits", "cr", "creditamt", "paidin"],
  vno: ["vno", "vouchernumber", "voucherno", "vchno", "voucher"],
  party: ["party", "partyname", "partyledger", "partyaccount"],
  ledger: ["ledger", "ledgername", "account", "vouchertype"],
  ref: ["ref", "reference", "refno", "chqrefno", "chequeno", "chqno", "referenceno"],
  no: ["no", "invoiceno", "invoicenumber", "invno"],
  gstin: ["gstin", "gstinofsupplier", "suppliergstin"],
  taxable: ["taxable", "taxablevalue", "taxableamount"],
  igst: ["igst", "integratedtax"],
  cgst: ["cgst", "centraltax"],
  sgst: ["sgst", "statetax", "stateuttax"],
  available: ["available", "itcavailable", "itcavailability"],
};
/** Finds the header row (bank exports often have a title block above it) and returns keyed rows. */
function tableRows(grid: unknown[][]): Record<string, unknown>[] {
  const known = new Set(Object.values(ALIASES).flat());
  let headerAt = -1;
  for (let i = 0; i < Math.min(grid.length, 40); i++) {
    const cells = (grid[i] || []).map((c) => key(String(c ?? "")));
    const dateCol = cells.some((c) => ALIASES.date.includes(c));
    const hits = cells.filter((c) => known.has(c)).length;
    if (dateCol && hits >= 2) { headerAt = i; break; }
  }
  if (headerAt < 0) throw Error("No header row with a Date column was found in the first 40 rows.");
  const head = (grid[headerAt] || []).map((c) => key(String(c ?? "")));
  return grid.slice(headerAt + 1)
    .filter((r) => (r || []).some((c) => String(c ?? "").trim() !== ""))
    .map((r) => {
      const out: Record<string, unknown> = {};
      head.forEach((h, i) => {
        if (!h) return;
        const field = Object.keys(ALIASES).find((f) => ALIASES[f].includes(h)) ?? h;
        if (out[field] === undefined || out[field] === "") out[field] = (r || [])[i];
      });
      return out;
    });
}
const fyPeriod = (y: string) => {
  const s = Number(y.slice(0, 4));
  return { start: `${s}-04-01`, end: `${s + 1}-03-31` };
};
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
    [pdfInfo, setPdfInfo] = useState<{ warnings: string[]; scanned: boolean; message?: string; opening: string | null; closing: string | null; checked: number } | null>(null),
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
    setPdfInfo(null);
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
        const j = await response.json().catch(() => ({}));
        if (!response.ok)
          throw Error(
            j.error ||
              "Unable to preview the PDF. Check that it is unlocked and under 3 MB.",
          );
        const found: { date: string; narration: string; amount: string; balance: string | null }[] = j.rows || [];
        setText(String(j.text || ""));
        setPdfRows(
          found.map((r) => ({
            date: r.date,
            narration: r.narration,
            amount: r.amount,
            balance: r.balance ?? "",
          })),
        );
        setPdfInfo({
          warnings: j.warnings || [],
          scanned: Boolean(j.scanned),
          message: j.message,
          opening: j.openingBalance ?? null,
          closing: j.closingBalance ?? null,
          checked: Number(j.balanceChecked || 0),
        });
        // The statement period follows the PDF's first and last line.
        if (found.length) {
          const dates = found.map((r) => r.date).sort();
          setPeriod({ start: dates[0], end: dates[dates.length - 1] });
        }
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
        raw = tableRows(
          parse(csvText, {
            bom: true,
            skip_empty_lines: true,
            trim: true,
            relax_column_count: true,
          }),
        );
      } else if (ext === "xls" || ext === "xlsx") {
        const x = await import("xlsx");
        const wb = x.read(await f.arrayBuffer(), {
          cellDates: false,
          sheetRows: 5100,
        });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        raw = tableRows(x.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "" }));
        setText(x.utils.sheet_to_csv(sheet));
      } else throw Error("Unsupported file format.");
      // Statement exports end with totals or notes rows: rows without a date are left out.
      let leftOut = 0;
      if (kind === "statement")
        raw = raw.filter((r) => {
          const ok = /^\d{4}-\d{2}-\d{2}$/.test(normalizeDate(r.date));
          if (!ok) leftOut += 1;
          return ok;
        });
      if (!raw.length || raw.length > 5000)
        throw Error("Import between 1 and 5,000 rows per file.");
      if (leftOut) setError(`${leftOut} row${leftOut === 1 ? "" : "s"} without a date (titles, totals, notes) left out.`);
      const normalized = raw.map(
        (r, index): Record<string, string | boolean> => {
          const vals = r;
          const val = (k: string) => String(vals[k] ?? "").trim();
          const cash = (k: string) => {
            const t = val(k).replace(/[₹,\s]/g, "").replace(/(cr|dr)$/i, "");
            return /^\(.*\)$/.test(t) ? "-" + t.slice(1, -1) : t;
          };
          const date = normalizeDate(vals.date);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
            throw Error(`Row ${index + 2}: the date "${val("date")}" is not a date (use DD/MM/YYYY, YYYY-MM-DD or 02-Apr-2026).`);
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
              ? (Number(cash("credit") || 0) - Number(cash("debit") || 0)).toFixed(2)
              : "");
          if (!/^-?\d+(\.\d{1,2})?$/.test(amount))
            throw Error(`Row ${index + 2}: the amount is missing or not a number.`);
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
        ? [...rows, ...pdfRows].filter(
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
              : pdfRows.length
                ? `PDF · ${pdfRows.length} bank lines read`
                : "PDF · no bank lines read"}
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
                  Bank lines read from the PDF (first 8 shown). They are saved
                  with the statement when you confirm.
                  {pdfInfo?.opening ? ` Opening balance ${pdfInfo.opening}.` : ""}
                  {pdfInfo?.closing ? ` Closing balance ${pdfInfo.closing}.` : ""}
                  {pdfInfo ? ` Running balance agrees on ${pdfInfo.checked} of ${pdfRows.length} lines.` : ""}
                </p>
                {previewTable(pdfRows)}
                {pdfInfo?.warnings.map((w) => (
                  <p key={w} role="alert">{w}</p>
                ))}
              </>
            ) : (
              <p role="alert">
                {pdfInfo?.message ||
                  "No bank lines were found in this PDF. It is stored privately when you confirm; upload the statement as Excel or CSV to import its lines."}
              </p>
            )
          ) : (
            <details open>
              <summary>Text read from the PDF</summary>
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
                setPdfInfo(null);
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
