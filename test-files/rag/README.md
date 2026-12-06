# RAG knowledge base test files (sample data)

Sab documents nakli (fictional) hain. Menu: **RAG workspace → RAG knowledge base**.

| File | Kya test hota hai |
|---|---|
| `sample-assessment-order-and-gst-notice.pdf` | Normal (text) PDF, 2 pages: income tax assessment order + GST notice |
| `sample-assessment-order-SCANNED.pdf` | Wahi PDF scanned (photo) copy — OCR se padha jata hai (10–20 second) |
| `sample-travel-expense-policy.docx` | Word file: travel / expense policy |
| `sample-board-meeting-notes.txt` | Text file: board meeting notes |

## Steps

1. Har file ke liye "Document title" likhiye (ya khali chhodiye) → file chuniye → **Upload and index**.
2. Scanned PDF par message aayega: "scanned PDF read with OCR (2 of 2 pages)".
3. Neeche list me 4 documents aur unke passages dikhne chahiye.
4. Search box me ye sawal puchiye:

| Sawal | Sabse upar kaunsa document aana chahiye |
|---|---|
| When must the appeal be filed? | Assessment order (PDF aur scanned dono) — "within 30 days … Form 35" |
| addition under section 68 cash deposits | Assessment order — Rs 12,00,000 |
| GST reply form and hearing date | GST notice — DRC-06, 15-05-2026 |
| hotel limit for managers | Travel policy (.docx) — Rs 5,500 per night |
| how many days to submit expense claims | Travel policy — 15 days |
| term loan interest rate | Board notes (.txt) — 9.4 percent |
| annual general meeting | Board notes — 25 September 2026 |

5. Kisi document par **Delete** dabaiye — wo list aur search dono se hat jana chahiye.

## Dhyan rakhein

- Bina AI key ke search **shabdon** se hoti hai: jo shabd document me likha hai wahi puchiye.
  Jaise "AGM date" se board notes nahi milenge (document me "annual general meeting" likha hai).
  Hinglish sawal me bhi English shabd (appeal, hotel, loan) match hote hain.
- `AI_GATEWAY_API_KEY` set karne ke baad naye upload kiye documents par meaning wali search bhi chalegi.
