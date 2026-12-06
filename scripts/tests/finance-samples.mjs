// Fictional bank statement files for the finance tests (no real data):
// a text PDF laid out like an Indian bank e-statement (wrapped narrations,
// withdrawal / deposit / balance columns, two pages), the same lines as CSV,
// and a Tally voucher CSV that matches most of them.
//   node scripts/tests/finance-samples.mjs <out-dir>
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { jsPDF } = require('jspdf')
const { autoTable } = require('jspdf-autotable')

const out = process.argv[2] ?? '/tmp/finance-samples'
mkdirSync(out, { recursive: true })

const opening = 250000
// [date dd/mm/yyyy, narration, ref, withdrawal, deposit]
const tx = [
  ['02/04/2026', 'NEFT CR-HDFC0000123-SAMPLE BUILDERS LLP-INV 1042 PAYMENT', 'N0921', 0, 118000],
  ['03/04/2026', 'UPI/DR/609312/SAMPLE STATIONERS/OK AXIS/OFFICE SUPPLIES', 'UPI312', 2450.5, 0],
  ['05/04/2026', 'CHQ PAID-000154-SAMPLE CONTRACTORS PVT LTD', '000154', 85000, 0],
  ['07/04/2026', 'TDS PAYMENT CHALLAN 281 Q4', 'CHL281', 12340, 0],
  ['09/04/2026', 'IMPS/CR/610045/SAMPLE TENANT RENT APRIL', 'IMP045', 0, 45000],
  ['10/04/2026', 'BANK CHARGES - SMS ALERT FEE', 'SC0410', 17.7, 0],
  ['12/04/2026', 'NEFT DR-SBIN0004567-SAMPLE CEMENT TRADERS-BILL 778', 'N1203', 64900, 0],
  ['15/04/2026', 'INTEREST CREDIT', 'INT15', 0, 1234.56],
  ['18/04/2026', 'RTGS CR-ICIC0000999-SAMPLE INFRA PROJECTS LTD-RA BILL 3', 'R1804', 0, 525000],
  ['20/04/2026', 'ATM WDL-SAMPLE ATM CHENNAI', 'ATM20', 10000, 0],
  ['22/04/2026', 'GST PAYMENT CPIN 26040012345', 'GST22', 48750, 0],
  ['25/04/2026', 'SALARY APRIL 2026 BULK TRANSFER', 'SAL25', 186500, 0],
  ['28/04/2026', 'NEFT CR-SAMPLE CUSTOMER TWO-ADVANCE', 'N2804', 0, 75000],
  ['30/04/2026', 'ELECTRICITY BILL TNEB 0420', 'EB30', 6230, 0],
]
const fmt = (n) => n ? n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''
let bal = opening
const rows = tx.map(([d, n, r, w, c]) => { bal = Math.round((bal - w + c) * 100) / 100; return [d, n, r, fmt(w), fmt(c), fmt(bal)] })

const doc = new jsPDF({ unit: 'pt', format: 'a4' })
doc.setFontSize(14); doc.text('SAMPLE BANK LIMITED', 40, 40)
doc.setFontSize(9)
doc.text('Statement of Account  ·  Account No: XXXXXXXX4321  ·  SAMPLE SKYLINE INFRA PRIVATE LIMITED', 40, 58)
doc.text('Period: 01/04/2026 to 30/04/2026', 40, 72)
doc.text(`Opening Balance: ${fmt(opening)}`, 40, 86)
autoTable(doc, {
  startY: 100,
  head: [['Date', 'Narration', 'Chq/Ref No', 'Withdrawal Amt', 'Deposit Amt', 'Balance']],
  body: rows,
  styles: { fontSize: 8, cellPadding: 3 },
  columnStyles: { 1: { cellWidth: 190 }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
  // Force a second page so the parser sees page breaks and repeated headers.
  rowPageBreak: 'avoid',
  didDrawPage: (data) => { doc.setFontSize(8); doc.text(`Page ${doc.getNumberOfPages()}`, 520, 820) },
  pageBreak: 'auto',
  margin: { bottom: 480 },
})
doc.text(`Closing Balance: ${fmt(bal)}`, 40, doc.lastAutoTable.finalY + 20)
writeFileSync(`${out}/sample-statement-apr-2026.pdf`, Buffer.from(doc.output('arraybuffer')))

const iso = (d) => d.split('/').reverse().join('-')
writeFileSync(`${out}/sample-statement-apr-2026.csv`, 'date,narration,debit,credit\n' + tx.map(([d, n, , w, c]) => `${iso(d)},"${n}",${w || ''},${c || ''}`).join('\n') + '\n')

// Vouchers as booked in Tally (dates a day or two later for some, amounts exact).
const v = [
  ['2026-04-02', 'RCPT-101', 'Sample Builders LLP', 'Sundry Debtors', 'INV 1042', 118000],
  ['2026-04-05', 'PYMT-201', 'Sample Contractors Pvt Ltd', 'Sundry Creditors', '000154', -85000],
  ['2026-04-07', 'PYMT-202', 'TDS Payable', 'TDS Payable', 'CHL281', -12340],
  ['2026-04-10', 'RCPT-102', 'Sample Tenant', 'Rent Received', 'APRIL', 45000],
  ['2026-04-13', 'PYMT-203', 'Sample Cement Traders', 'Sundry Creditors', 'BILL 778', -64900],
  ['2026-04-18', 'RCPT-103', 'Sample Infra Projects Ltd', 'Sundry Debtors', 'RA BILL 3', 525000],
  ['2026-04-22', 'PYMT-204', 'GST Payable', 'GST Payable', 'CPIN 26040012345', -48750],
  ['2026-04-25', 'PYMT-205', 'Salary Payable', 'Salary', 'APRIL', -186500],
  ['2026-04-29', 'RCPT-104', 'Sample Customer Two', 'Advance from customers', 'ADVANCE', 75000],
]
writeFileSync(`${out}/sample-tally-vouchers-apr-2026.csv`, 'date,vno,party,ledger,ref,amount\n' + v.map((r) => r.map((x) => `"${x}"`).join(',')).join('\n') + '\n')
console.log('opening', opening, 'closing', bal, 'lines', tx.length, '->', out)

// The same statement as a scanned copy: every page only an image (no text layer), for OCR.
const { PDFParse } = require('pdf-parse')
const parser = new PDFParse({ data: new Uint8Array(doc.output('arraybuffer')) })
const shots = await parser.getScreenshot({ desiredWidth: 1700, imageBuffer: false, imageDataUrl: true })
await parser.destroy()
// Scanners save JPEG pages: re-encode each page as JPEG to keep the file small.
const { createCanvas, loadImage } = require(createRequire(require.resolve('pdf-parse')).resolve('@napi-rs/canvas'))
const scan = new jsPDF({ unit: 'pt', format: 'a4' })
for (const [i, page] of shots.pages.entries()) {
  const image = await loadImage(page.dataUrl)
  const canvas = createCanvas(image.width, image.height)
  canvas.getContext('2d').drawImage(image, 0, 0)
  if (i) scan.addPage()
  scan.addImage(canvas.toBuffer('image/jpeg', 80), 'JPEG', 0, 0, 595.28, 841.89)
}
writeFileSync(`${out}/sample-statement-apr-2026-scanned.pdf`, Buffer.from(scan.output('arraybuffer')))
console.log('scanned copy', shots.pages.length, 'pages')
