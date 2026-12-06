"use client";
import { GroupCompanySelect } from "@/components/groups/group-company-select";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import {
  Landmark,
  ArrowUpRight,
  Sun,
  Moon,
  ShieldCheck,
  FileUp,
  Layers3,
} from "lucide-react";
import { financeGroups, lenses, weights } from "@/lib/finance-engine";
import { Importer, type Submit } from "./importer";
import { OcrQueue } from "./ocr";
import { Grid, Tax, GST, Profile, rupees, type Invoice } from "./review";
import "./finance.css";
type Account = { id: string; name: string; last4: string };
type Row = {
  id: string;
  date: string;
  narration: string;
  amount: string;
  statement: string;
  score: string | null;
  status: string | null;
  matchId: string | null;
  vno: string | null;
};
type Data = {
  accounts: Account[];
  files: {
    id: string;
    created: string;
    updated: string;
    format: string;
    status: string;
    account: string;
    fy: string;
    periodStart: string;
    periodEnd: string;
  }[];
  transactions: Row[];
  settings: { provider: string; settings: Record<string, string> }[];
  entries: { vno: string; party: string; ledger: string; amount: string }[];
  documents: Invoice[];
  audit: { action: string; summary: string; created: string }[];
  gateway?: { configured: boolean };
};
const fetcher = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw Error("Unable to load finance records.");
  return r.json();
};
const dateText = (v: string) => new Date(v).toLocaleDateString("en-IN");
const stamp = (v: string) =>
  new Date(v).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const startYear = (() => {
  const now = new Date();
  return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
})();
const fyLabel = (s: number) =>
  `${s}-${String((s + 1) % 100).padStart(2, "0")}`;
const fyOptions = Array.from({ length: 10 }, (_, i) =>
  fyLabel(startYear - 6 + i),
);
const currentFy = fyLabel(startYear);
const groups = Object.keys(financeGroups);
export function FinanceWorkspace({
  navigate,
}: {
  navigate: (s: string) => void;
}) {
  const [selected, select] = useState(""),
    [year, setYear] = useState(currentFy),
    [editing, setEditing] = useState(""),
    [group, g] = useState("Overview"),
    [view, v] = useState("Overview"),
    [light, toggle] = useState(true),
    [busy, setBusy] = useState(false),
    [notice, n] = useState("");
  const { data: companies, error: companyError } = useSWR<
    { id: string; name: string; groupId: string | null }[]
  >("/api/finance", fetcher);
  const company = selected || companies?.[0]?.id || "",
    companyName = companies?.find((c) => c.id === company)?.name || "";
  const {
    data: d,
    error,
    mutate,
  } = useSWR<Data>(
    company
      ? "/api/finance?company=" +
        encodeURIComponent(company) +
        (year ? "&fy=" + encodeURIComponent(year) : "")
      : null,
    fetcher,
    {
      // Poll only while an OCR dispatch is in flight, so extracted lines appear
      // on their own when the signed callback lands instead of needing a reload.
      refreshInterval: (latest) =>
        latest?.files?.some((f) => f.status.startsWith("OCR pending "))
          ? 15000
          : 0,
    },
  );
  const go = (section: string, item?: string) => {
    g(section);
    v(item || financeGroups[section]?.[0] || "Overview");
    setEditing("");
    n("");
  };
  // Shared POST. `submit` keeps the boolean contract the importer and review
  // forms rely on; the OCR queue calls `post` directly so it can render the
  // returned message beside the button that produced it rather than only in
  // the page-level notice at the top of a long scroll.
  const post = async (
    action: string,
    data: unknown,
    extra?: Record<string, string | File>,
  ): Promise<{ ok: boolean; message: string }> => {
    if (!company) return { ok: false, message: "Select a company first." };
    try {
      const f = new FormData();
      f.set("company", company);
      f.set("action", action);
      f.set("fy", year);
      f.set("data", JSON.stringify(data));
      Object.entries(extra || {}).forEach(([k, val]) => f.set(k, val));
      const r = await fetch("/api/finance", { method: "POST", body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(j.error || "Request failed.");
      await mutate();
      return { ok: true, message: j.message || "Done." };
    } catch (e) {
      return {
        ok: false,
        message: e instanceof Error ? e.message : "Request failed.",
      };
    }
  };
  const submit: Submit = async (action, data, extra) => {
    if (busy) return false;
    setBusy(true);
    n("");
    const result = await post(action, data, extra);
    n(result.message);
    setBusy(false);
    return result.ok;
  };
  // Feedback used to render only at the top of the page, so actions triggered
  // from a button further down looked like they did nothing.
  const noticeRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (notice)
      noticeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [notice]);
  const tx = d?.transactions || [],
    files = d?.files || [],
    acc = d?.accounts || [];
  const credit = tx.reduce((s, r) => s + Math.max(0, +r.amount), 0),
    debit = tx.reduce((s, r) => s + Math.max(0, -r.amount), 0);
  const props = { accounts: acc, submit, busy, fy: year, companyName };
  const ledger = (rows: Row[]) => (
    <Grid
      headers={[
        "Date",
        "Narration",
        "Withdrawal (Dr)",
        "Deposit (Cr)",
        "Voucher",
        "Amplitude",
        "Status",
      ]}
      rows={rows.map((r) => [
        r.date,
        r.narration,
        +r.amount < 0 ? rupees(-Number(r.amount)) : "—",
        +r.amount > 0 ? rupees(+r.amount) : "—",
        r.vno || "—",
        r.score ? Math.round(+r.score * 100) + "%" : "—",
        r.status || "Unreconciled",
      ])}
    />
  );
  const history = (editable = false) => (
    <Grid
      headers={[
        "Uploaded",
        "FY",
        "Statement period",
        "Account",
        "Format",
        "Last updated",
        "Processing status",
        ...(editable ? ["Edit", "Delete"] : []),
      ]}
      rows={files.map((f) => [
        stamp(f.created),
        f.fy,
        `${dateText(f.periodStart)} – ${dateText(f.periodEnd)}`,
        acc.find((a) => a.id === f.account)?.name || "Bank account",
        f.format.toUpperCase(),
        stamp(f.updated),
        f.status,
        ...(editable
          ? [
              <button
                key={f.id}
                disabled={busy}
                onClick={() => setEditing(editing === f.id ? "" : f.id)}
              >
                {editing === f.id ? "Close editor" : "Edit record"}
              </button>,
              <button
                key={f.id + "-delete"}
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Delete this statement, its stored file and its bank lines? Suggested matches of these lines are removed too.",
                    )
                  )
                    void submit("statement-delete", { id: f.id });
                }}
              >
                Delete
              </button>,
            ]
          : []),
      ])}
    />
  );
  const jump = (section: string, item: string) => (
    <button className="fin-link" onClick={() => go(section, item)}>
      {item}
      <ArrowUpRight size={16} />
    </button>
  );
  return (
    <div className={"fin" + (light ? " light" : "")}>
      <header className="fin-head">
        <div className="fin-kicker">
          <Landmark size={19} />
          NETFIX / FINANCE OS
        </div>
        <div className="fin-head">
          <GroupCompanySelect
            companies={(companies ?? []).map((c) => ({ id: c.id, name: c.name, groupId: c.groupId }))}
            value={company}
            onChange={(id) => {
              select(id);
              setEditing("");
              n("");
            }}
            disabled={busy}
            selectClass="fin-company-select"
            labelClass="fin-picker"
            groupLabel="Group"
            companyLabel="Finance company"
          />
          <select
            aria-label="Financial year"
            disabled={busy}
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              setEditing("");
              n("");
            }}
          >
            <option value="">All financial years</option>
            {fyOptions.map((f) => (
              <option key={f} value={f}>
                FY {f}
              </option>
            ))}
          </select>
          <button
            onClick={() => toggle(!light)}
            aria-label={light ? "Use dark theme" : "Use light theme"}
          >
            {light ? <Moon size={16} /> : <Sun size={16} />}
          </button>
        </div>
      </header>
      <h1>Financial intelligence</h1>
      <p>Banking, books and statutory review in one company workspace.</p>
      <nav className="fin-bar" aria-label="Finance sections">
        {["Overview", ...groups].map((s) => (
          <button key={s} aria-current={group === s} onClick={() => go(s)}>
            {s}
          </button>
        ))}
      </nav>
      {group !== "Overview" && (
        <nav className="fin-group" aria-label={group + " pages"}>
          {financeGroups[group].map((s) => (
            <button
              key={s}
              aria-current={view === s}
              onClick={() => {
                v(s);
                n("");
              }}
            >
              {s}
            </button>
          ))}
        </nav>
      )}
      {notice && (
        <p className="fin-feedback" role="status" ref={noticeRef}>
          {notice}
        </p>
      )}
      {(error || companyError) && (
        <p role="alert">
          Unable to load company data. Check your session and retry.
        </p>
      )}
      {companies && !companies.length && (
        <section className="fin-panel">
          <h3>Set up your first company</h3>
          <p>
            Finance uses the same company records as the organisation master.
            Create a company there to enable imports and settings.
          </p>
          <button onClick={() => navigate("Organisation master")}>
            Open organisation master
          </button>
        </section>
      )}
      {!companies && !companyError && <p>Loading company directory…</p>}
      {company && !d && !error && <p>Loading company finance records…</p>}
      {view !== "Overview" && <h2>{view}</h2>}
      {d && view !== "Overview" && (
        // The statement importer stays mounted (hidden) across page switches so
        // an in-progress upload survives until it is confirmed; only changing
        // the company resets the draft.
        <div key={company} hidden={view !== "Statement Upload"}>
          <Importer kind="statement" {...props} />
        </div>
      )}
      {view === "Overview" ? (
        <>
          <div className="fin-sect">
            <div>
              <h2>Treasury overview</h2>
              <p>Cash movement across the latest 1,000 imported lines.</p>
            </div>
            <button
              className="fin-primary"
              onClick={() => go("Banking", "Statement Upload")}
            >
              <FileUp size={16} />
              Upload statement
            </button>
          </div>
          <div className="fin-grid">
            {[
              ["Bank inflows", credit],
              ["Bank outflows", debit],
              ["Net movement", credit - debit],
            ].map(([name, num]) => (
              <section className="fin-panel" key={name}>
                <small>{name}</small>
                <div className="fin-value">{d ? rupees(Number(num)) : "—"}</div>
                <span>
                  {name === "Net movement"
                    ? "Inflows less outflows"
                    : "Imported bank lines"}
                </span>
              </section>
            ))}
          </div>
          <section className="fin-panel">
            <div className="fin-sect">
              <h3>Statement register</h3>
              <small>Recent imports</small>
            </div>
            {history()}
          </section>
          <div className="fin-grid">
            <section className="fin-panel">
              <Layers3 className="fin-signal" />
              <h3>Reconcile the books</h3>
              <p>Compare bank movements with exported Tally vouchers.</p>
              {jump("Banking", "Bank Reconciliation")}
            </section>
            <section className="fin-panel">
              <ShieldCheck className="fin-signal" />
              <h3>Review tax positions</h3>
              <p>Inspect invoice differences and prepare working papers.</p>
              {jump("Compliance", "GST Compliance")}
            </section>
          </div>
        </>
      ) : (
        d && (
          <div key={company + view + year}>
              {view === "Bank Accounts" ? (
                <>
                  <section className="fin-panel">
                    <Grid
                      headers={["Bank", "Account ending"]}
                      rows={acc.map((a) => [a.name, "•••• " + a.last4])}
                    />
                  </section>
                  <form
                    className="fin-panel"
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
                    <h3>Register a bank account</h3>
                    <p>
                      This links an account to the company master; it does not
                      authorize a live feed.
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
                    <button disabled={busy} className="fin-primary">
                      Add bank account
                    </button>
                  </form>
                </>
              ) : view === "Statement Upload" ? (
                <>
                  <section className="fin-panel">
                    <div className="fin-sect">
                      <h3>Statement records</h3>
                      <small>
                        Each import stores the company id, financial year and
                        statement period; edit an old record to correct them.
                      </small>
                    </div>
                    {history(true)}
                    {editing &&
                      (() => {
                        const f = files.find((x) => x.id === editing);
                        if (!f) return null;
                        const years = fyOptions.includes(f.fy)
                          ? fyOptions
                          : [f.fy, ...fyOptions];
                        return (
                          <form
                            key={f.id}
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const fd = new FormData(e.currentTarget);
                              if (
                                await submit(
                                  "statement-update",
                                  {
                                    id: f.id,
                                    account: String(fd.get("account") || ""),
                                  },
                                  {
                                    fy: String(fd.get("fy") || ""),
                                    periodStart: String(
                                      fd.get("periodStart") || "",
                                    ),
                                    periodEnd: String(
                                      fd.get("periodEnd") || "",
                                    ),
                                  },
                                )
                              )
                                setEditing("");
                            }}
                          >
                            <h4>
                              Edit statement record · uploaded{" "}
                              {stamp(f.created)}
                            </h4>
                            <div className="fin-grid">
                              <label>
                                Financial year
                                <select name="fy" defaultValue={f.fy} required>
                                  {years.map((y) => (
                                    <option key={y} value={y}>
                                      FY {y}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label>
                                Period start
                                <input
                                  type="date"
                                  name="periodStart"
                                  defaultValue={f.periodStart}
                                  required
                                />
                              </label>
                              <label>
                                Period end
                                <input
                                  type="date"
                                  name="periodEnd"
                                  defaultValue={f.periodEnd}
                                  required
                                />
                              </label>
                              <label>
                                Bank account
                                <select
                                  name="account"
                                  defaultValue={f.account}
                                >
                                  <option value="">Keep current</option>
                                  {acc.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {a.name} · {a.last4}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>
                            <div className="fin-sect">
                              <button className="fin-primary" disabled={busy}>
                                Save record changes
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setEditing("")}
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        );
                      })()}
                  </section>
                </>
              ) : view === "OCR Processing" ? (
                <OcrQueue
                  files={files}
                  lines={tx}
                  accounts={acc}
                  company={company}
                  gateway={d.gateway?.configured ?? false}
                  post={post}
                />
              ) : view === "Bank Reconciliation" ||
                view === "Entries & Approvals" ? (
                <>
                  <Importer kind="vouchers" {...props} />
                  <section className="fin-panel">
                    <div className="fin-sect">
                      <h3>Bank-to-book matching</h3>
                      <button
                        className="fin-primary"
                        disabled={busy}
                        onClick={() => submit("match", {})}
                      >
                        Run reconciliation
                      </button>
                    </div>
                    <p>
                      {tx.length} bank lines · {d.entries.length} book vouchers
                      {year ? ` · FY ${year}` : " · all years"} ·{" "}
                      {tx.filter((r) => r.status === "Cleared" || r.status === "Approved").length}{" "}
                      cleared or approved ·{" "}
                      {tx.filter((r) => r.status === "Probable").length} to review ·{" "}
                      {tx.filter((r) => !r.status).length} unmatched. Vouchers
                      come from the file imported above and, when a Tally
                      connection is linked to this company (Integrations →
                      Tally), from its synced receipts and payments.
                    </p>
                    {ledger(tx)}
                    {tx.some((r) => r.status === "Probable" || r.status === "Cleared") && (
                      <div className="fin-review">
                        <h4>Review suggested matches</h4>
                        {tx
                          .filter((r) => r.status === "Probable" || (view === "Entries & Approvals" && r.status === "Cleared"))
                          .slice(0, 100)
                          .map((r) => (
                            <div key={r.id} className="fin-sect">
                              <span>
                                {r.date} · {r.narration.slice(0, 60)} ·{" "}
                                {rupees(+r.amount)} → voucher {r.vno} (
                                {r.score ? Math.round(+r.score * 100) : 0}% ·{" "}
                                {r.status})
                              </span>
                              <span>
                                {r.status === "Probable" && (
                                  <button
                                    disabled={busy}
                                    onClick={() => submit("approve", { id: r.matchId })}
                                  >
                                    Approve
                                  </button>
                                )}{" "}
                                <button
                                  disabled={busy}
                                  onClick={() => submit("reject", { id: r.matchId })}
                                >
                                  Reject
                                </button>
                              </span>
                            </div>
                          ))}
                      </div>
                    )}
                    <p>
                      Internal approval only. No voucher is written to Tally.
                    </p>
                  </section>
                </>
              ) : view === "Matching Engine" ? (
                <section className="fin-panel">
                  <p>
                    Cleared ≥ 80% · Probable ≥ 45%. A voucher can match only one
                    line. Ledger-master evidence is unscored until connected.
                  </p>
                  <Grid
                    headers={["Dimension", "Lens", "Weight"]}
                    rows={lenses.map((s, i) => ["D" + (i + 1), s, weights[i]])}
                  />
                </section>
              ) : group === "Settings" ? (
                <Profile
                  provider={view}
                  settings={
                    d.settings.find((s) => s.provider === view)?.settings
                  }
                  submit={submit}
                  busy={busy}
                />
              ) : view === "GST Compliance" ? (
                <>
                  <Importer kind="invoices" {...props} />
                  <GST docs={d.documents} />
                </>
              ) : view === "Income Tax" ? (
                <Tax />
              ) : view === "Vendors" || view === "Customers" ? (
                <section className="fin-panel">
                  <p>
                    Counterparties from imported{" "}
                    {view === "Vendors" ? "payment" : "receipt"} vouchers.
                  </p>
                  <Grid
                    headers={["Party", "Total voucher amount"]}
                    rows={Object.entries(
                      d.entries
                        .filter((r) =>
                          view === "Vendors" ? +r.amount < 0 : +r.amount > 0,
                        )
                        .reduce(
                          (m, r) => ({
                            ...m,
                            [r.party]: (m[r.party] || 0) + Math.abs(+r.amount),
                          }),
                          {} as Record<string, number>,
                        ),
                    ).map(([k, val]) => [k, rupees(val)])}
                  />
                </section>
              ) : group === "Registers" ? (
                <section className="fin-panel">
                  <p>
                    {view === "Income Register" || view === "Expense Register"
                      ? "Cash movements only; not booked income or deductible expenses."
                      : "Based on the latest 1,000 bank lines."}
                  </p>
                  {ledger(
                    tx.filter((r) =>
                      view === "Income Register"
                        ? +r.amount > 0
                        : view === "Expense Register"
                          ? +r.amount < 0
                          : view === "Bank Charges"
                            ? /\b(charges?|bank fee)\b/i.test(r.narration)
                            : view === "Intercompany"
                              ? /intercompany|inter-company/i.test(r.narration)
                              : true,
                    ),
                  )}
                </section>
              ) : view === "Audit & Exceptions" ? (
                <>
                  <section className="fin-panel">
                    <h3>Review queue</h3>
                    {ledger(
                      tx.filter((r) => !r.status || r.status === "Probable"),
                    )}
                  </section>
                  <section className="fin-panel">
                    <h3>Activity journal</h3>
                    <Grid
                      headers={["Date", "Event", "Description"]}
                      rows={d.audit.map((a) => [
                        dateText(a.created),
                        a.action,
                        a.summary,
                      ])}
                    />
                  </section>
                </>
              ) : view === "Financial Analysis" ||
                view === "Financial Statements" ? (
                <section className="fin-panel">
                  <h3>Cash movement working</h3>
                  <Grid
                    headers={["Measure", "Amount"]}
                    rows={[
                      ["Receipts", rupees(credit)],
                      ["Payments", rupees(debit)],
                      ["Net movement", rupees(credit - debit)],
                    ]}
                  />
                  <p>
                    Cash movement is not profit. A verified trial balance and
                    opening balances are required for Schedule P&L and Schedule
                    BS.
                  </p>
                </section>
              ) : view === "TDS Compliance" || view === "Other Statutory" ? (
                <section className="fin-panel">
                  <h3>Transactions for review</h3>
                  <p>
                    Narration-based screening only; verify against statutory
                    returns.
                  </p>
                  {ledger(
                    tx.filter((r) =>
                      (view === "TDS Compliance"
                        ? /\btds\b/i
                        : /\b(pf|esi|epf|professional tax)\b/i
                      ).test(r.narration),
                    ),
                  )}
                </section>
              ) : view === "RAG Repository" ? (
                <section className="fin-panel">
                  <p>
                    Open the project document repository. Statements are not
                    automatically shared with a model.
                  </p>
                  <button onClick={() => navigate("RAG knowledge base")}>
                    Open knowledge base
                  </button>
                </section>
              ) : view === "AI Agent Workspace" ? (
                <section className="fin-panel">
                  <h3>Exception review</h3>
                  <p>
                    AI explanations are not enabled. Review the underlying bank
                    evidence before approving any match.
                  </p>
                  {jump("Intelligence", "Audit & Exceptions")}
                </section>
              ) : (
                <section className="fin-panel">
                  <h3>Filing review sequence</h3>
                  <ol>
                    {[
                      "Confirm company and year",
                      "Import bank evidence",
                      "Reconcile vouchers",
                      "Review GST credit",
                      "Compare tax regimes",
                      "Verify financial statements",
                      "Obtain accountant approval",
                    ].map((s, i) => (
                      <li key={s}>
                        {i + 1}. {s}
                      </li>
                    ))}
                  </ol>
                  <p>
                    Readiness is not scored without verified inputs across all
                    30 dimensions.
                  </p>
                </section>
              )}
          </div>
        )
      )}
    </div>
  );
}
