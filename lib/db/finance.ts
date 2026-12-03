import {
  pgSchema,
  uuid,
  text,
  numeric,
  date,
  timestamp,
  jsonb,
  boolean,
} from "drizzle-orm/pg-core";
const f = pgSchema("netfix_finance");
const id = () => uuid("id").primaryKey().defaultRandom();
const scope = () => ({
  owner: text("owner_id").notNull(),
  company: uuid("company_id").notNull(),
});
const money = (s: string) => numeric(s, { precision: 18, scale: 2 }).notNull();
export const statements = f.table("statements", {
  id: id(),
  ...scope(),
  account: uuid("account_id").notNull(),
  digest: text("digest").notNull(),
  path: text("path").notNull(),
  format: text("format").notNull(),
  status: text("status").notNull(),
  fy: text("fy").notNull(),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  created: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updated: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
export const lines = f.table("lines", {
  id: id(),
  ...scope(),
  statement: uuid("statement_id").notNull(),
  fy: text("fy").notNull(),
  date: date("book_date").notNull(),
  narration: text("narration").notNull(),
  amount: money("amount"),
});
export const profiles = f.table("profiles", {
  id: id(),
  ...scope(),
  provider: text("provider").notNull(),
  settings: jsonb("settings").$type<Record<string, string>>().notNull(),
});
export const vouchers = f.table("vouchers", {
  id: id(),
  ...scope(),
  vno: text("vno").notNull(),
  fy: text("fy").notNull(),
  date: date("book_date").notNull(),
  party: text("party").notNull(),
  ledger: text("ledger").notNull(),
  ref: text("ref").notNull(),
  amount: money("amount"),
});
export const matches = f.table("matches", {
  id: id(),
  ...scope(),
  line: uuid("line_id").notNull(),
  voucher: uuid("voucher_id").notNull(),
  score: numeric("score").notNull(),
  dims: jsonb("dims").notNull(),
  status: text("status").notNull(),
  approvedBy: text("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
});
export const invoices = f.table("invoices", {
  id: id(),
  ...scope(),
  source: text("source").notNull(),
  gstin: text("gstin").notNull(),
  no: text("inv_no").notNull(),
  fy: text("fy").notNull(),
  date: date("book_date").notNull(),
  taxable: money("taxable"),
  igst: money("igst"),
  cgst: money("cgst"),
  sgst: money("sgst"),
  available: boolean("available").notNull(),
});
