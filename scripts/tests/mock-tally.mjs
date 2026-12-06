// Mock Tally servers for tests. NOT a real Tally: they answer the same XML
// requests with replies shaped like TallyPrime / Tally.ERP 9 replies.
//  - edition 'prime': banner "TallyPrime Server is Running", answers TDL Collection requests (UTF-8)
//  - edition 'erp9':  banner "Tally.ERP 9 Server is Running", refuses Collection requests and
//                     answers only legacy "Export Data" reports, in UTF-16 LE with BOM
import http from 'node:http'

const LEDGERS = [
  { guid: 'g-led-1', name: 'Cash', parent: 'Cash-in-Hand', open: '5000.00', close: '-12500.00 Dr' },
  { guid: 'g-led-2', name: 'ABC Traders', parent: 'Sundry Debtors', open: '0', close: '-25000.00', gstin: '27ABCDE1234F1Z5' },
  { guid: 'g-led-3', name: 'Sales @18%', parent: 'Sales Accounts', open: '0', close: '21186.44' },
]
const VOUCHERS = [
  { guid: 'g-v-1', date: '20250415', type: 'Sales', number: 'S-1', party: 'ABC Traders', amount: '-25000.00', lines: [['ABC Traders', '-25000.00', 'Yes'], ['Sales @18%', '21186.44', 'No'], ['Output IGST', '3813.56', 'No']] },
  { guid: 'g-v-2', date: '20250420', type: 'Receipt', number: 'R-1', party: 'ABC Traders', amount: '12500.00', lines: [['Cash', '-12500.00', 'Yes'], ['ABC Traders', '12500.00', 'No']] },
]

function primeLedgers() {
  return LEDGERS.map((l) => `<LEDGER NAME="${l.name}"><GUID>${l.guid}</GUID><PARENT>${l.parent}</PARENT><OPENINGBALANCE>${l.open}</OPENINGBALANCE><CLOSINGBALANCE>${l.close}</CLOSINGBALANCE>${l.gstin ? `<LEDGSTREGDETAILS.LIST><GSTIN>${l.gstin}</GSTIN></LEDGSTREGDETAILS.LIST>` : ''}<ALTERID>7</ALTERID></LEDGER>`).join('')
}
function erp9Ledgers() {
  return LEDGERS.map((l) => `<TALLYMESSAGE><LEDGER NAME="${l.name}" RESERVEDNAME=""><GUID>${l.guid}</GUID><PARENT>${l.parent}</PARENT><OPENINGBALANCE>${l.open}</OPENINGBALANCE><CLOSINGBALANCE>${l.close}</CLOSINGBALANCE>${l.gstin ? `<PARTYGSTIN>${l.gstin}</PARTYGSTIN>` : ''}</LEDGER></TALLYMESSAGE>`).join('')
}
function vouchers(listTag, from, to) {
  return VOUCHERS.filter((v) => (!from || v.date >= from) && (!to || v.date <= to)).map((v) => `<VOUCHER VCHTYPE="${v.type}"><DATE>${v.date}</DATE><GUID>${v.guid}</GUID><VOUCHERTYPENAME>${v.type}</VOUCHERTYPENAME><VOUCHERNUMBER>${v.number}</VOUCHERNUMBER><PARTYLEDGERNAME>${v.party}</PARTYLEDGERNAME><NARRATION>Test &amp; check</NARRATION>${v.lines.map(([ledger, amount, positive]) => `<${listTag}><LEDGERNAME>${ledger}</LEDGERNAME><ISDEEMEDPOSITIVE>${positive}</ISDEEMEDPOSITIVE><AMOUNT>${amount}</AMOUNT></${listTag}>`).join('')}</VOUCHER>`).join('')
}
const pick = (xml, tag) => (xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) ?? [])[1]

export function startMockTally(edition, port) {
  const requests = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      requests.push(body)
      const send = (xml) => {
        if (edition === 'erp9') {
          res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-16' })
          res.end(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]))
        } else {
          res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' })
          res.end(xml)
        }
      }
      if (req.method === 'GET') return send(`<RESPONSE>${edition === 'erp9' ? 'Tally.ERP 9' : 'TallyPrime'} Server is Running</RESPONSE>`)
      const from = pick(body, 'SVFROMDATE'); const to = pick(body, 'SVTODATE')
      if (body.includes('<TYPE>Collection</TYPE>')) {
        if (edition === 'erp9') return send('<RESPONSE>Unknown Request, cannot be processed</RESPONSE>')
        if (body.includes('<TYPE>Company</TYPE>')) return send('<ENVELOPE><BODY><DATA><COLLECTION><COMPANY NAME="Mock Traders Pvt Ltd"><NAME>Mock Traders Pvt Ltd</NAME><GUID>c-1</GUID></COMPANY></COLLECTION></DATA></BODY></ENVELOPE>')
        if (body.includes('<TYPE>Ledger</TYPE>')) return send(`<ENVELOPE><BODY><DATA><COLLECTION>${primeLedgers()}</COLLECTION></DATA></BODY></ENVELOPE>`)
        if (body.includes('<TYPE>Voucher</TYPE>')) return send(`<ENVELOPE><BODY><DATA><COLLECTION>${vouchers('LEDGERENTRIES.LIST', from, to)}</COLLECTION></DATA></BODY></ENVELOPE>`)
      }
      const report = pick(body, 'REPORTNAME')
      if (report === 'List of Companies') return send('<ENVELOPE><BODY><DATA><TALLYMESSAGE><COMPANY NAME="Mock Traders Pvt Ltd"><NAME>Mock Traders Pvt Ltd</NAME></COMPANY></TALLYMESSAGE></DATA></BODY></ENVELOPE>')
      if (report === 'List of Accounts') return send(`<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA>${erp9Ledgers()}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`)
      if (report === 'Voucher Register') return send(`<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA><TALLYMESSAGE>${vouchers('ALLLEDGERENTRIES.LIST', from, to)}</TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`)
      send('<RESPONSE>Unknown Request, cannot be processed</RESPONSE>')
    })
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, requests, close: () => new Promise((r) => server.close(r)) })))
}
