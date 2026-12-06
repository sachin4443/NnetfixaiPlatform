// Writes three sample workbooks (company profiles, directors, addresses) with made-up
// companies, laid out like real client files, for screenshots and training.
//   node scripts/tests/migration-samples.mjs <output-folder>
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const XLSX = createRequire(import.meta.url)('xlsx')
const out = process.argv[2] ?? 'migration-samples'
mkdirSync(out, { recursive: true })
const save = (file, rows) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Template'); XLSX.writeFile(wb, `${out}/${file}`) }
const cos = [
  ['GC-9001', 'SAMPLE SKYLINE INFRA PRIVATE LIMITED', 'Private limited company', '11-Jan-2007', 'U45200TN2007PTC900001', 'AAGCS9001K', 'Chennai', 'Tamil Nadu', '600041'],
  ['GC-9002', 'SAMPLE RIVERSIDE DEVELOPERS PRIVATE LIMITED', 'Private limited company', '09-Aug-2010', 'U45400TN2010PTC900002', 'Not Available', 'Chennai', 'Tamil Nadu', '600041'],
  ['GC-9003', 'SAMPLE HILLTOP POWER LIMITED', 'Limited company', '29-May-2007', 'U40100AP2007PLC900003`', 'AAHCS9003M', 'Tirupati', 'Andhra Pradesh', '517520'],
  ['GC-9004', 'SAMPLE LEARNING FOUNDATION', 'Institutions', '17-Apr-2009', 'U80300PY2009NPL900004', 'AAHTS9004N', 'Pondicherry', 'Puducherry', '605111'],
]
save('01.profile-sample.xlsx', [
  ['Group company code', 'Company code', 'Legal name', 'Trade name / brand', 'Entity type', 'Date of incorporation / formation', 'CIN / LLPIN / registration number', 'PAN', 'Industry / sector', 'Fiscal year', 'Accounting currency', 'Entity status', 'Record verification status', 'Website', 'Primary email', 'Primary phone', 'Registered address · line 1', 'City / district', 'State / union territory', 'Postal code', 'Country'],
  ...cos.map((c, i) => [c[0], '', c[1], 'Sample Group', c[2], c[3], c[4], c[5], 'Construction & Infrastructure', 'April - March', 'INR', 'Active', 'Draft', 'https://www.example.com', 'accounts@example.com', '+91 98400 00000', `${i + 1} Sample Street`, c[6], c[7], c[8], 'India']),
])
save('02.people-sample.xlsx', [
  ['', 'Group company code', 'Company code', 'Company name', 'Full legal name', 'Person type', 'DIN / DPIN', 'Designation', 'Appointment date', 'Nationality', 'Conflict declaration', 'Status'],
  ['a', 'GC-9001', 'GC-9001', cos[0][1], '', 'Director', '09000001-ASHA VERMA', 'Director', ' 2015-12-14', 'Indian', 'Declared', 'Active'],
  ['a', 'GC-9001', 'GC-9001', cos[0][1], '', 'Director', '09000002-RAVI KUMAR', 'Managing Director', '2016-03-30', 'Indian', 'Declared', 'Active'],
  ['a', 'GC-9002', 'GC-9002', cos[1][1], '', 'Director', '09000003-MEENA IYER', 'Director', '20-10-2016', 'Indian', 'Declared', 'Active'],
  ['b', 'GC-9003', 'GC-9003', cos[2][1], '', 'Director', '09000004-Additional Director', 'Additional Director', 'GANESH .', 'Indian', 'Declared', 'Active'],
  ['w', 'GC-9004', 'GC-9004', cos[3][1], '', 'Director', '', '', '', 'Indian', 'Declared', 'Active'],
])
save('03.addresses-sample.xlsx', [
  ['Group company code', 'Company code', 'Company name', 'Office type', 'Address line 1', 'City / district', 'State / union territory', 'PIN / postal code', 'Country', 'Effective from', 'Effective to', 'Verification status'],
  ...cos.map((c, i) => [c[0], '', c[1], 'Head office', `${i + 1} Sample Street`, c[6], c[7], c[8], 'India', c[3], c[3], 'Verified']),
])
console.log(`3 sample files written to ${out}`)
