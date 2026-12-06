# GST Intelligence — sample test files (SAMPLE data)

Sab files **synthetic** hain (GSTIN, invoice, notice reference — sab sample). Kisi asli taxpayer ka data nahi hai.

Pehle **GST intelligence** khol kar upar se Group → Company chuniye (koi bhi sample company chalegi).

## 1. GSTR-2B reconciliation — `gstr2b-reconciliation-oct-2026.xlsx`

**Returns & Reconciliation → GSTR-2B reconciliation** → file chuniye → period `2026-10`, tolerance `1` → **Upload and reconcile**.

File me do sheets hain: *Books* (9 lines) aur *GSTR-2B* (8 lines). Expected result:

| Status | Count |
|--------|-------|
| Matched | 4 |
| Amount mismatch | 1 |
| Rate mismatch | 1 |
| HSN mismatch | 1 |
| Duplicate in books | 1 |
| Missing in GSTR-2B | 1 |
| Missing in books | 1 |

ITC difference: **₹29,760**. Run *Reconciliation runs* aur lines *Reconciliation items* me save hote hain; **ITC analysis** me risk dikhega.

## 2. Notice (PDF text) — `sample-notice-drc01.pdf`

**Notice Intelligence → Notice register** → file → **Read and preview** → fields check karke **Save to register**.

Expected: DRC-01, ref `ZD2711260012345`, Section 73 (DEMAND_S73), tax ₹4,85,600, interest ₹1,12,340,
penalty ₹48,560, total ₹6,46,500, reply due 20-12-2026, hearing 05-01-2027.
Same reference dobara save karne par **"already in the register"** (409) aana chahiye.
Phir **Draft replies** me reply draft banta hai — "AI DRAFT — NOT FILED" ke saath, aur ek review case khulta hai.

## 3. Notice (scanned) — `sample-notice-drc01-scanned.pdf`

Same steps. Isme text layer nahi hai, isliye OCR chalta hai (badge "OCR", confidence ~94%). Reference
`ZD2711260012345` read hona chahiye. (Pehli file save karne ke baad ise save karoge to duplicate refuse hoga — sahi hai.)

## 4. Legal update — `sample-notification-99-2026.pdf`

**Automatic Legal Updates → Update queue** → file + source → **Ingest**.

Flow (spec ke hisaab se, koi step skip nahi hota):

1. State **REVIEW_PENDING**, impact me *Section 39* dikhega.
2. Publish dabane par refuse — pehle expert approval chahiye.
3. **Auditor & Expert Panel**: unverified expert decide nahi kar sakta; checklist poori honi chahiye; verified expert **Approve**.
4. Source verify kariye (**Verify source**), phir **Publish** → state **PUBLISHED**, passage knowledge base me.
5. **Legal Research** / **Ask Netfix** me "section 39 return" poochne par yahi passage milta hai.

## Automated check

```bash
ORG_EMAIL=<org admin email> ORG_PASSWORD=<password> node scripts/tests/gst-intelligence.test.mjs
```

25 checks: library seed (31 documents, 131 provisions + versions, 37 jurisdictions), 19 engine surfaces, law-as-of
(Section 74A sirf 1-Nov-2024 se), notice PDF + OCR, register + duplicate, draft reply, 2B reconciliation,
update → review → approve → verify → publish → search, research citations, MCP tools, audit run.
Naye organisation (Root se banaya) par bhi 25/25 pass.
