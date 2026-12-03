export const weights = [3, 1.5, 3, 2, 1, 1, 0.5, 0.5, 1, 0];
export const lenses = [
  "Amount",
  "Date proximity",
  "Reference",
  "Party words",
  "Direction",
  "Statutory keywords",
  "Ledger master",
  "Group company",
  "Candidate uniqueness",
  "Observer probability",
];
type Line = { id: string; date: string; narration: string; amount: string };
type Voucher = {
  id: string;
  date: string;
  amount: string;
  party: string;
  ref: string;
  ledger: string;
};
export function reconcile(rows: Line[], vs: Voucher[], company: string) {
  const candidates: {
    line: string;
    voucher: string;
    score: number;
    dims: number[];
  }[] = [];
  for (const l of rows) {
    const a = Number(l.amount),
      n = l.narration.toLowerCase();
    const pool = vs.filter(
      (v) =>
        Math.sign(a) === Math.sign(Number(v.amount)) &&
        Math.abs(a - Number(v.amount)) <= Math.abs(a) * 0.05,
    );
    const scored = pool.map((v) => {
      const days = Math.abs(Date.parse(l.date) - Date.parse(v.date)) / 86400000;
      const party = v.party
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length > 2);
      const statutory = (s: string) =>
        s.toLowerCase().match(/\b(tds|gst)\b/)?.[0];
      const dims = [
        a === Number(v.amount) ? 1 : 0.5,
        days === 0 ? 1 : days <= 3 ? 0.6 : days <= 7 ? 0.3 : 0,
        Number(!!v.ref && n.includes(v.ref.toLowerCase())),
        party.length
          ? party.filter((w) => n.includes(w)).length / party.length
          : 0,
        1,
        Number(!!statutory(n) && statutory(n) === statutory(v.ledger)),
        0,
        Number(!!company && n.includes(company.toLowerCase())),
        1 / pool.length,
        0,
      ];
      return {
        line: l.id,
        voucher: v.id,
        dims,
        score: dims.reduce((s, d, i) => s + d * weights[i], 0) / 13.5,
      };
    });
    const sum = scored.reduce((s, c) => s + Math.exp(c.score * 8), 0);
    for (const c of scored) {
      c.dims[9] = Math.exp(c.score * 8) / sum;
      if (c.score >= 0.45) candidates.push(c);
    }
  }
  const usedL = new Set<string>(),
    usedV = new Set<string>();
  return candidates
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.line.localeCompare(b.line) ||
        a.voucher.localeCompare(b.voucher),
    )
    .filter((c) => {
      if (usedL.has(c.line) || usedV.has(c.voucher)) return false;
      usedL.add(c.line);
      usedV.add(c.voucher);
      return true;
    });
}
export function normalIncomeTax(income: number, old: boolean) {
  const slabs = old
    ? [
        [250000, 0],
        [500000, 0.05],
        [1000000, 0.2],
        [Infinity, 0.3],
      ]
    : [
        [400000, 0],
        [800000, 0.05],
        [1200000, 0.1],
        [1600000, 0.15],
        [2000000, 0.2],
        [2400000, 0.25],
        [Infinity, 0.3],
      ];
  let prev = 0,
    tax = 0;
  for (const [top, rate] of slabs) {
    tax += Math.max(0, Math.min(top, income) - prev) * rate;
    prev = top;
  }
  if (income <= (old ? 500000 : 1200000))
    tax = Math.max(0, tax - (old ? 12500 : 60000));
  else if (!old) tax = Math.min(tax, income - 1200000);
  return Math.round((tax * 1.04) / 10) * 10;
}
export const financeGroups: Record<string, string[]> = {
  Banking: [
    "Bank Accounts",
    "Statement Upload",
    "OCR Processing",
    "Bank Reconciliation",
    "Matching Engine",
    "Entries & Approvals",
  ],
  Registers: [
    "Transaction Intelligence",
    "Income Register",
    "Expense Register",
    "Bank Charges",
    "Vendors",
    "Customers",
    "Intercompany",
    "Accounting Ledger",
  ],
  Compliance: [
    "GST Compliance",
    "Income Tax",
    "TDS Compliance",
    "Other Statutory",
  ],
  Intelligence: [
    "Financial Analysis",
    "Financial Statements",
    "Tax Planning",
    "AI Agent Workspace",
    "RAG Repository",
    "Audit & Exceptions",
  ],
  Settings: [
    "Tally Integration",
    "Bank Feed",
    "GST Portal",
    "Income Tax Portal",
    "TDS Portal",
    "n8n Automation",
  ],
};
export const mask = (s: string) =>
  s
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, "[PAN masked]")
    .replace(
      /\d(?:[ -]?\d){7,}/g,
      (m) => "••••" + m.replace(/\D/g, "").slice(-4),
    );
