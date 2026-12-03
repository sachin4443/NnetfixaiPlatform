# n8n OCR gateway — integration guide

The Financial Intelligence "Send PDF to OCR" button does not call an OCR vendor
directly. It hands the PDF to an n8n workflow over a signed webhook, and n8n
posts the extracted lines back to a second signed webhook. Both directions are
authenticated with the same HMAC-SHA256 shared secret — there is no API key, no
bearer token, and n8n never needs to sign in to NETFIX.

Code that implements this:

| Direction | File |
| --- | --- |
| NETFIX → n8n | `lib/finance-gateway.ts` (`sendWorkflow`) |
| n8n → NETFIX | `app/api/n8n/callback/route.ts` |
| Dispatch trigger | `app/api/finance/route.ts`, `action === "ocr"` and `action === "ping"` |

---

## 1. Environment variables

Set these in v0 (Settings → Vars) or the Vercel project environment. Locally
they go in `.env.development.local`.

| Variable | Value | Notes |
| --- | --- | --- |
| `N8N_BASE_URL` | `https://your-instance.app.n8n.cloud` | **Origin only.** No path, no `/webhook`, no trailing slash. |
| `N8N_WEBHOOK_SECRET` | 64 random hex chars | Generate with `openssl rand -hex 32`. Must equal the n8n Crypto credential's HMAC secret. |
| `APP_ORIGIN` | `https://your-app.vercel.app` | Optional. Only the finance CSRF allowlist reads it — the callback route authenticates by HMAC signature, not by origin. |

Only `N8N_BASE_URL` and `N8N_WEBHOOK_SECRET` are required for the gateway.
Leave `APP_ORIGIN` **unset** in a v0 preview: `app/api/finance/route.ts` already
trusts `V0_RUNTIME_URL`, `V0_BUILD_URL` and the Vercel deployment hosts, and
setting `APP_ORIGIN` switches that route to strict mode
(`if (process.env.APP_ORIGIN) return false`), which disables the
x-forwarded-host fallback and can lock you out of the finance API. Set it only
in production, to the exact public origin.

Two constraints are enforced in code and are the usual cause of a 503:

- `N8N_BASE_URL` **must be `https:`**. `sendWorkflow` throws
  `Automation gateway requires HTTPS.` for `http://`, so a local n8n on
  `http://localhost:5678` will never work — use an n8n Cloud instance or put
  self-hosted n8n behind TLS.
- `N8N_BASE_URL` must be the **origin**. The URL is built with
  `new URL('/webhook/bank-upload', base)`, which discards any path on `base`.
  `https://host/n8n/` resolves to `https://host/webhook/bank-upload`, not
  `https://host/n8n/webhook/bank-upload`.

Until both variables are set, `ocrGatewayConfigured()` returns false and the OCR
button replies *"OCR gateway is not configured… Nothing was dispatched."* The
statement row is deliberately left untouched, so nothing needs rolling back.
Restart the dev server (or redeploy) after adding them.

---

## 2. What NETFIX sends to n8n

`sendWorkflow(name, payload)` POSTs to `{N8N_BASE_URL}/webhook/{name}`.

Two workflow names exist:

### `bank-upload` — the OCR job

```json
{
  "owner": "user-uuid",
  "company": "company-uuid",
  "statement": "statement-uuid",
  "job": "job-uuid",
  "fileBase64": "<base64 of the original PDF>",
  "mode": "extract-only",
  "allowModel": false,
  "timestamp": "2026-11-22T10:15:00.000Z"
}
```

- `mode: "extract-only"` and `allowModel: false` mean: parse the document, do
  not send it to an LLM. Honour them — bank statements are confidential.
- The response body is ignored; only the status code matters. Anything non-2xx
  produces *"The OCR gateway did not accept the PDF."* and the statement is
  returned to `Awaiting PDF extraction` so the dispatch is retryable.
- Timeout is **12 seconds**. Respond immediately and do the OCR work
  asynchronously — do not make NETFIX wait for extraction.
- `redirect: "error"` is set, so the webhook must not redirect. A trailing-slash
  mismatch on the path is the usual cause.

### `ping` — the provider test in the Settings tab

```json
{
  "provider": "<provider name>",
  "nonce": "random-uuid",
  "company": "company-uuid",
  "settings": { },
  "timestamp": "2026-11-22T10:15:00.000Z"
}
```

This one **is** read. n8n must answer synchronously with:

```json
{ "ok": true, "provider": "<same provider>", "nonce": "<same nonce>" }
```

Any other shape gives *"Gateway returned no verified provider test."*

### Signature header (both directions)

```
Content-Type: application/json
x-netfix-signature: <hex HMAC-SHA256 of the exact raw request body>
```

The signature covers the raw bytes, not a re-serialised object. Key order,
whitespace and number formatting all matter.

---

## 3. What n8n must send back

`POST {APP_ORIGIN}/api/n8n/callback` with the same `x-netfix-signature` header.

```json
{
  "job": "job-uuid",
  "statement": "statement-uuid",
  "company": "company-uuid",
  "owner": "user-uuid",
  "timestamp": "2026-11-22T10:16:30.000Z",
  "lines": [
    { "date": "2026-04-01", "narration": "NEFT CR-ACME PVT LTD", "amount": "125000.00" },
    { "date": "2026-04-03", "narration": "IMPS-RENT", "amount": "-45000.50" }
  ]
}
```

Validation rules, all enforced before anything is written:

| Rule | Detail |
| --- | --- |
| Size | Body and `content-length` must be ≤ 1,000,000 bytes → else `413` |
| Signature | Hex HMAC-SHA256 of the raw body, 64 word chars → else `403` |
| `job` / `statement` / `company` | Must be UUIDs |
| `owner` | String, 1–150 chars |
| `timestamp` | ISO 8601, within **±5 minutes** of server time → else `400`. Generate it when you send, never echo the inbound one. |
| `lines` | 1–1000 entries → else `400` |
| `lines[].date` | `YYYY-MM-DD` |
| `lines[].narration` | 1–600 chars. NETFIX masks account/card numbers itself, so send the raw narration. |
| `lines[].amount` | **String**, not a number: `/^-?\d{1,13}(\.\d{1,2})?$/`. `"125000.00"` and `"-45000.50"` pass; `125000.0` and `"1,25,000.00"` fail. |

Echo `owner`, `company`, `statement` and `job` back **exactly** as received. The
write is guarded by

```sql
where id = statement and owner = owner and company = company
  and status = 'OCR pending <job>'
```

so a callback only lands on the row that is still waiting for that specific job.
If the operator pressed *Reset* in the meantime, the status no longer matches and
you get `409 { "accepted": false }` — the lines are discarded, never duplicated.

Responses: `200 {"accepted":true}` on success, `409` stale job, `400` schema or
timestamp, `403` signature, `413` too large. On success the statement moves to
`OCR imported · review required`, the lines are inserted, and an `ocr_callback`
entry is appended to the audit log with `actorEmail: "automation"`.

The callback route has no session check — the HMAC **is** the authentication.
Keep the secret out of the workflow JSON, out of git, and out of n8n execution
logs.

---

## 4. Building the n8n workflow

`docs/n8n-netfix-ocr.workflow.json` in this repo is an importable skeleton with
both webhooks, both signature checks and the callback signer already wired.
Import it via **Workflows → ⋯ → Import from File**.

Then:

1. **Create the Crypto credential.** Credentials → New → **Crypto** → name it
   `NETFIX HMAC secret` → Hmac Secret = the exact value of
   `N8N_WEBHOOK_SECRET`. Select it in all three Crypto nodes.
2. **Set the callback URL.** In `POST callback`, replace
   `https://YOUR-APP-URL/api/n8n/callback` with your real deployment origin.
3. **Check the extraction node.** `Extract PDF text` uses Operation = *Extract
   From PDF* and Input Binary Field = `data`. It reads the PDF's existing text
   layer only, so a scanned statement produces no text and `Build lines` throws
   a clear error instead of posting an empty callback. For scans, deploy the
   PaddleOCR service in `ocr/` and swap this node for an HTTP Request to it.

   Note for n8n Cloud: `$env` is unavailable there
   (`N8N_BLOCK_ENV_ACCESS_IN_NODE` cannot be changed), so any node that needs a
   secret must take it from a credential or a literal value, never from
   `{{ $env.SOMETHING }}`.
4. **Tune the parser.** The `Build lines` Code node holds a generic
   `date … narration … amount` regex. Bank layouts differ; adjust it and check
   the output before trusting it.
5. **Activate the workflow.** The toggle must be on. NETFIX calls the
   **production** URL `/webhook/bank-upload`; the `/webhook-test/…` URL only
   works while you are listening for a test event in the editor.

### Node settings that must not change

- **Webhook → Options → Raw Body: on.** Without it n8n re-serialises the JSON
  and the HMAC will never match. With it on, the raw string is `$json.body` and
  headers are `$json.headers` (lower-cased keys).
- **Webhook `bank-upload` → Respond: Immediately.** OCR is slower than the
  12-second client timeout.
- **Webhook `ping` → Respond: Using 'Respond to Webhook' Node.** It must return
  the echoed `provider` and `nonce`.
- **HTTP Request `POST callback` → Body: raw, Content-Type
  `application/json`,** sending the exact string that was signed. Do not use the
  JSON body type — n8n would re-serialise it and break the signature.

### Signature verification without `require('crypto')`

The skeleton computes the HMAC with the **Crypto node** (Action `Hmac`, Type
`SHA256`, Encoding `HEX`) and compares it in a Code node using a branchless XOR
loop, so it is constant-time and needs no built-in module allowlist.

If you prefer `crypto.timingSafeEqual` directly, set
`NODE_FUNCTION_ALLOW_BUILTIN=crypto` on the n8n instance (on the task runners if
you use them) and restart. n8n Cloud allows `crypto` by default.

---

## 5. Testing end to end

1. Set the two variables, restart, and confirm the OCR queue no longer reports
   the gateway as unconfigured — `GET /api/finance?company=…` returns
   `gateway.configured: true`.
2. In the Settings tab, run the provider test. It exercises `/webhook/ping` and
   proves the secret matches in both directions.
3. Upload a statement PDF, press **Send PDF to OCR**. The row becomes
   `OCR pending <job>` and the queue polls every 15 seconds.
4. In n8n, open the execution and check the `POST callback` response.
   `{"accepted":true}` means the lines are in the review table.
5. If it stalls, press **Reset** on the row to return it to
   `Awaiting PDF extraction` and dispatch again.

### Failure → cause

| Symptom | Cause |
| --- | --- |
| `OCR gateway is not configured` | `N8N_BASE_URL` or `N8N_WEBHOOK_SECRET` missing in that environment |
| `Automation gateway requires HTTPS.` | `N8N_BASE_URL` is `http://` |
| `Gateway did not accept the request.` | 404 (workflow not active, or wrong path), 5xx, or a redirect |
| `The OCR gateway did not accept the PDF.` | Same, caught after the row was already flipped — it is released automatically |
| Callback `403` | Signature mismatch: Raw Body off, wrong secret, or the body was re-serialised |
| Callback `400` | Schema violation, or `timestamp` older than 5 minutes |
| Callback `409` | The row was reset or already imported; the job UUID no longer matches |
| Callback `413` | More than 1,000 lines or a body over 1 MB — split the statement |
