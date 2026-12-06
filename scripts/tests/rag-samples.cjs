// node scripts/tests/rag-samples.cjs <output dir>
// Fictional RAG test documents: a text PDF (assessment order), its scanned copy, a Word policy, a text note.
const fs = require('fs')
const path = require('path')
const { jsPDF } = require('jspdf')
const { PDFParse } = require('pdf-parse')
const { createRequire } = require('module')
const OUT = process.argv[2]

const order = [
  'SAMPLE INCOME TAX DEPARTMENT',
  'ASSESSMENT ORDER UNDER SECTION 143(3) OF THE INCOME-TAX ACT, 1961',
  '',
  'Assessee: SAMPLE SKYLINE INFRA PRIVATE LIMITED',
  'PAN: AAGCS9001K        Assessment Year: 2025-26        Date of order: 12-03-2026',
  '',
  '1. The return of income was filed on 28-10-2025 declaring a total income of Rs 84,50,000.',
  '2. During the assessment, unexplained cash deposits of Rs 12,00,000 in the current',
  '   account with Sample Bank were noticed. The assessee could not explain the source.',
  '3. An addition of Rs 12,00,000 is made under section 68 as unexplained cash credit.',
  '4. Disallowance of Rs 3,40,000 is made under section 40(a)(ia) for non-deduction of TDS',
  '   on contractor payments.',
  '5. The total assessed income is Rs 99,90,000. Tax demand including interest under',
  '   sections 234A, 234B and 234C is Rs 6,25,400.',
  '6. Penalty proceedings under section 270A are initiated separately.',
  '',
  'APPEAL: The assessee may file an appeal before the Commissioner of Income-tax (Appeals)',
  'within 30 days of receipt of this order, in Form 35, online on the income tax portal.',
  '',
  'PAYMENT: The demand must be paid within 30 days of the notice of demand under section 156.',
  'Interest under section 220(2) applies on late payment.',
  '',
  'Sample Assessing Officer, Ward 1(1), Chennai',
]

const pdf = new jsPDF({ unit: 'pt', format: 'a4' })
pdf.setFontSize(10.5)
let y = 60
for (const line of order) { pdf.text(line, 50, y); y += 17 }
pdf.addPage()
y = 60
const notice = [
  'SAMPLE GST DEPARTMENT - SHOW CAUSE NOTICE (FORM GST DRC-01)',
  '',
  'Taxpayer: SAMPLE SKYLINE INFRA PRIVATE LIMITED   GSTIN: 33AAGCS9001K1Z5',
  'Period: April 2024 to March 2025',
  '',
  'Input tax credit of Rs 4,80,000 was claimed on invoices of a supplier whose registration',
  'was cancelled from 01-06-2024. The credit is proposed to be reversed under section 73',
  'with interest under section 50 and a penalty of 10 percent.',
  '',
  'REPLY: Reply in Form GST DRC-06 within 30 days of this notice.',
  'Personal hearing: 15-05-2026 at 11:00 AM.',
]
for (const line of notice) { pdf.text(line, 50, y); y += 17 }
const pdfBytes = Buffer.from(pdf.output('arraybuffer'))
fs.writeFileSync(path.join(OUT, 'sample-assessment-order-and-gst-notice.pdf'), pdfBytes)

;(async () => {
  // Scanned copy: pages as JPEG images only (no text layer), for OCR.
  const parser = new PDFParse({ data: new Uint8Array(pdfBytes) })
  const shots = await parser.getScreenshot({ desiredWidth: 1700, imageBuffer: false, imageDataUrl: true })
  await parser.destroy()
  const { createCanvas, loadImage } = require(createRequire(require.resolve('pdf-parse')).resolve('@napi-rs/canvas'))
  const scan = new jsPDF({ unit: 'pt', format: 'a4' })
  for (const [i, page] of shots.pages.entries()) {
    const image = await loadImage(page.dataUrl)
    const canvas = createCanvas(image.width, image.height)
    canvas.getContext('2d').drawImage(image, 0, 0)
    if (i) scan.addPage()
    scan.addImage(canvas.toBuffer('image/jpeg', 80), 'JPEG', 0, 0, 595.28, 841.89)
  }
  fs.writeFileSync(path.join(OUT, 'sample-assessment-order-SCANNED.pdf'), Buffer.from(scan.output('arraybuffer')))
  console.log('pdfs written')
})()
