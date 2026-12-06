# GST engine operations: official law text, source monitoring, notifications, filing evidence, AI

## 1. Official law text (Legal Knowledge Library → Official law text)

The bare text of the Acts is loaded from the official publisher, split into sections and stored as provision versions
with effective dates (earlier versions are kept, never overwritten), plus one searchable passage per section used by
search, AI research and Ask Netfix. Every load keeps the source URL and SHA-256 and opens an expert spot-check review.

| Text | Publisher | Bundled copy |
|---|---|---|
| CGST Act 2017 as enacted | cbic-gst.gov.in | yes |
| CGST Act as amended up to 31-08-2021 | cbic-gst.gov.in (PDF) | yes |
| CGST Act consolidated 2022 | taxinformation.cbic.gov.in | no — upload the PDF if the site is unreachable |
| IGST, UTGST, Compensation Cess Acts 2017; Constitution (101st Amendment) | cbic-gst.gov.in | yes |
| Maharashtra GST Act, MVAT Act, CST Act 1956, Central Excise Act 1944 | state / CBIC sites | no — upload |

* **Load** tries the publisher, then the bundled official copy (`data/gst-law/*.txt.gz`, built by
  `node --experimental-strip-types scripts/gst/build-law-snapshots.mts`; `manifest.json` records the source URL and hashes).
* **Upload publisher file** on a row loads the PDF/HTML you downloaded from the official site.
* **Load another Act or Rules**: any State GST Act, GST Rules, VAT, Service Tax, Excise, Customs — by upload or official URL.
* New organisations get the bundled texts automatically on the first scheduler run.
* Only `https://…gov.in / …nic.in` addresses are fetched; every redirect is checked; private network addresses are refused.

**Case law → Add a judgment**: upload a judgment (or official court URL). It is stored UNVERIFIED and is not used in
answers until an expert approves the review case; approval marks it LEGAL_REVIEWED and publishes its passages.

## 2. Automatic source monitoring (Automatic Legal Updates → Monitored sources; National Engine → Source health)

* The server checks each official source on its own interval (CBIC notifications/circulars hourly, GST Council twice a day, …).
* robots.txt is respected; only government hosts are read.
* The first check records what is already listed as the **baseline**; later checks find **new** documents.
* With auto-ingest on, new documents go through the normal pipeline (quarantine → parse/OCR → classify → diff → impact →
  expert review). **Nothing is published automatically.** Sources that list no direct links are watched for page changes.
* After 3 failures in a row a HIGH notification is raised; the reason is shown in Source health.
* Settings per source: monitor on/off, interval, auto-ingest. Buttons: Scan now, Scan all now, Send for review.
* Server timer: `GST_MONITOR_TICK_MINUTES` (default 15), off with `GST_SOURCE_MONITOR=off`; external scheduler:
  `POST /api/cron/source-monitor` with `Authorization: Bearer $CRON_SECRET`.

## 3. Notifications (bell in the top bar)

Raised for: new legal update in review (severity from its priority), update **published** (blueprint step 20 — source,
time, status, review state, affected modules and companies), review case opened, source failing, page changed / new
documents found, official text loaded. People see only notifications of modules they have the right to view.
CRITICAL and HIGH notifications are also emailed to the organisation administrator (organisation or platform SMTP).

## 4. Filing evidence (Returns & Reconciliation → Filing evidence)

The engine never files returns or makes payments (spec: "Never file returns, make payments…"); live GSTN/GSP filing is
deliberately not connected. After filing on the GST portal, record the ARN, upload the acknowledgement / filed return /
PMT-06 challan (CPIN, CIN, amount). The return is marked FILED (or FILED_LATE after its due date), the file is kept with
its SHA-256, and the ARN found in the uploaded acknowledgement is compared with the ARN entered.

## 5. AI provider

One setting for every AI feature (`lib/ai/provider.ts`): `AI_PROVIDER=gateway` (AI Gateway key), `private`
(any OpenAI-compatible server — Ollama, vLLM, LM Studio — so documents never leave your network), or `off`.
Without AI everything still works: deterministic engines, keyword search and the guide answer.

Private model example (Ollama on the same server):

```
ollama pull llama3.1:8b
ollama pull nomic-embed-text
AI_PRIVATE_BASE_URL=http://localhost:11434/v1
AI_PRIVATE_CHAT_MODEL=llama3.1:8b
AI_PRIVATE_EMBEDDING_MODEL=nomic-embed-text
```

Vectors are stored with the model that made them; after a model change the scheduler re-embeds knowledge-base passages
in batches (200 per organisation per tick). Embeddings narrower than 1536 dimensions are zero-padded (cosine similarity
unchanged). Root → System health shows the AI mode and models (never keys).

## Data isolation (instead of row-level security)

Each organisation has its **own PostgreSQL database** (`saas_org_NNNN`); a request is routed to exactly one database
from the signed-in user's organisation, and every GST row is additionally scoped by `owner_user_id`. Row-level security
is designed for many tenants sharing one database; with one database per organisation there is no other tenant's row
in the database to protect, so RLS would add no isolation. Database-per-organisation is the stronger boundary
(separate backups, restores and size limits per organisation).
