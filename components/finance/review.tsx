"use client";
import { useState, type ReactNode } from "react";
import { normalIncomeTax } from "@/lib/finance-engine";
import type { Submit } from "./importer";
export const rupees = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(n);
export function Grid({
  headers,
  rows,
  empty = "No records for the selected company.",
}: {
  headers: string[];
  rows: ReactNode[][];
  empty?: string;
}) {
  return (
    <div className="fin-scroll">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (
                  <td
                    key={j}
                    className={
                      typeof v === "string" && v.includes("₹") ? "num" : ""
                    }
                  >
                    {v}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={headers.length}>{empty}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
export function Tax() {
  const [income, set] = useState(""),
    [iea, setIea] = useState(false);
  const n = Number(income),
    ok = income !== "" && n >= 0 && n <= 5000000;
  return (
    <section className="fin-panel">
      <small>AY 2026–27 · individual workings</small>
      <h3>Compare ordinary business income</h3>
      <p>
        Resident individual under 60. Enter taxable income after adjustments.
        This estimate excludes special-rate income, surcharge, interest and
        filing fees.
      </p>
      <label>
        Taxable income (₹)
        <input
          type="number"
          min="0"
          value={income}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <label>
        <span>
          <input
            type="checkbox"
            checked={iea}
            onChange={(e) => setIea(e.target.checked)}
          />{" "}
          Form 10-IEA filed by the due date
        </span>
      </label>
      {ok ? (
        <Grid
          headers={["Regime", "Estimated tax including cess"]}
          rows={[
            ["New regime", rupees(normalIncomeTax(n, false))],
            [
              "Old regime",
              iea
                ? rupees(normalIncomeTax(n, true))
                : "Eligibility not confirmed",
            ],
          ]}
        />
      ) : (
        <p>Enter an income up to ₹50 lakh for this comparison.</p>
      )}
      <p>
        Workings only; verify eligibility and rates with your chartered
        accountant before filing.
      </p>
    </section>
  );
}
export function Profile({
  provider,
  settings,
  submit,
  busy,
}: {
  provider: string;
  settings?: Record<string, string>;
  submit: Submit;
  busy: boolean;
}) {
  const tally = provider === "Tally Integration";
  return (
    <form
      className="fin-panel"
      onSubmit={async (e) => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(e.currentTarget));
        await submit("profile", {
          provider,
          host: "",
          port: "",
          ledger: "",
          companyName: "",
          ...values,
        });
      }}
    >
      <small>Integration profile · not connected</small>
      <h3>{provider} settings</h3>
      <p>
        {tally
          ? "Save the company and ledger used by your internal TallyPrime gateway."
          : "Store the reporting profile here. Provider authorization and a verified gateway are required for live synchronization."}{" "}
        No credentials are collected here.
      </p>
      {tally && (
        <p>
          To pull vouchers from Tally automatically, add the connection in{" "}
          <b>Integrations &amp; data sources → Tally</b>, link it to this
          company and sync it: its receipts and payments are then used by{" "}
          <b>Bank Reconciliation</b> without a voucher file.
        </p>
      )}
      <div className="fin-grid">
        <label>
          {tally ? "Tally company" : "Profile label"}
          <input
            name="companyName"
            required
            maxLength={120}
            defaultValue={settings?.companyName}
          />
        </label>
        <label>
          Financial year
          <input
            name="fy"
            required
            pattern="[0-9]{4}-[0-9]{2}"
            defaultValue={settings?.fy || "2025-26"}
          />
        </label>
        {tally && (
          <>
            <label>
              Internal host
              <input
                name="host"
                required
                pattern="[a-zA-Z0-9.\-]+"
                defaultValue={settings?.host || "localhost"}
              />
            </label>
            <label>
              Port
              <input
                name="port"
                type="number"
                min="1"
                max="65535"
                required
                defaultValue={settings?.port || "9000"}
              />
            </label>
            <label>
              Bank ledger
              <input name="ledger" required defaultValue={settings?.ledger} />
            </label>
          </>
        )}
        <label>
          Access policy
          <select name="mode" defaultValue={settings?.mode || "Read only"}>
            <option>Read only</option>
            {tally && <option>Assisted</option>}
          </select>
        </label>
      </div>
      <button disabled={busy} className="fin-primary">
        Save profile
      </button>{" "}
      <button
        type="button"
        disabled={busy || !settings}
        onClick={() => submit("ping", { provider })}
      >
        Test saved connection
      </button>
      {tally && (
        <details>
          <summary>Read request · XML template</summary>
          <pre>
            {
              "<ENVELOPE>\n  <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>\n  <BODY><EXPORTDATA><REQUESTDESC>\n    <REPORTNAME>Day Book</REPORTNAME>\n  </REQUESTDESC></EXPORTDATA></BODY>\n</ENVELOPE>"
            }
          </pre>
        </details>
      )}
    </form>
  );
}
export type Invoice = {
  gstin: string;
  no: string;
  date: string;
  source: string;
  igst: string;
  cgst: string;
  sgst: string;
  taxable: string;
  available: boolean;
};
export function GST({ docs }: { docs: Invoice[] }) {
  const heads = ["igst", "cgst", "sgst"] as const;
  const key = (i: Invoice) =>
    [
      i.gstin,
      i.no,
      Number(i.date.slice(0, 4)) - (Number(i.date.slice(5, 7)) < 4 ? 1 : 0),
    ].join(":");
  const books = new Map(
      docs
        .filter((d) => d.source === "Purchase register")
        .map((i) => [key(i), i]),
    ),
    portal = new Map(
      docs.filter((d) => d.source === "GSTR-2B").map((i) => [key(i), i]),
    );
  return (
    <section className="fin-panel">
      <h3>Invoice-wise reconciliation</h3>
      <p>
        Supplier and normalized invoice number, by financial year. Tolerance: ₹1
        per tax head. Matched credit is not a filing entitlement; review payment
        dates and Section 16(4) before claiming ITC.
      </p>
      <Grid
        headers={[
          "Invoice",
          "Date",
          "Tax per source",
          "Result",
          "Portal ITC flag",
        ]}
        rows={[...new Set([...portal.keys(), ...books.keys()])].map((k) => {
          const p = portal.get(k),
            b = books.get(k),
            i = (p || b)!;
          return [
            i.no,
            i.date,
            rupees(heads.reduce((s, h) => s + Number(i[h]), 0)),
            !p
              ? "Not in GSTR-2B"
              : !b
                ? "Not in books"
                : heads.every((h) => Math.abs(Number(p[h]) - Number(b[h])) <= 1)
                  ? "Matched"
                  : "Value mismatch",
            p?.available ? "Available" : "Not available",
          ];
        })}
      />
    </section>
  );
}
