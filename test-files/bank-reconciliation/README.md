# Bank reconciliation test files (sample data, April 2026)

Sab data nakli (fictional) hai. Statement period: 01-04-2026 se 30-04-2026, isliye **FY 2026-27** chuniye.

| File | Kis liye |
|---|---|
| `sample-statement-apr-2026.pdf` | Bank statement PDF (net-banking jaisa, text wala), 2 pages, 14 lines |
| `sample-statement-apr-2026-scanned.pdf` | Wahi statement scanned (photo) copy — OCR test ke liye |
| `sample-statement-apr-2026.csv` | Wahi statement CSV me |
| `sample-tally-vouchers-apr-2026.xlsx` | Tally vouchers (Excel), 9 vouchers |
| `sample-tally-vouchers-apr-2026.csv` | Wahi vouchers CSV me |

Opening balance 2,50,000.00 · Closing balance 5,98,046.36

## Steps

1. Financial intelligence → upar company chuniye (koi bhi, jaise AARAM CONSTRUCTIONS) aur **FY 2026-27**.
2. Banking → **Bank Accounts**: ek bank account add kariye (agar nahi hai).
3. Banking → **Statement Upload**: `sample-statement-apr-2026.pdf` daaliye.
   - Preview me **14 lines** aani chahiye, "Running balance agrees on 14 of 14 lines".
   - Import kariye.
4. Banking → **Bank Reconciliation** → **Import Tally vouchers**: `sample-tally-vouchers-apr-2026.xlsx` (ya .csv) daaliye.
   - "Imported 9 vouchers" aana chahiye.
5. **Bank-to-book matching** → Run reconciliation.
   - Expected: **9 matches**, **5 bank lines unmatched** (bank charges, interest, ATM, electricity bill, UPI — inke voucher file me nahi hain).
6. Suggested matches ko **Approve** / **Reject** karke dekhiye.

## Scanned PDF test

Statement Upload me `sample-statement-apr-2026-scanned.pdf` daaliye (pehle wala statement delete karke, ya doosre bank account / company me):
- 5–10 second lagenge (OCR).
- Preview me "Scanned PDF: lines were read with OCR … confidence ~88%" aur 14 lines aani chahiye.

Note: ek hi statement do baar import karne par duplicate lines ban sakti hain — dobara test karne se pehle Statement records me purana statement **Delete** kar dijiye.
