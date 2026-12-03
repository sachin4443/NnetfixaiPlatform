# n8n Cloud setup for NETFIX OCR

Click-by-click guide for the **n8n Cloud + built-in PDF extraction** path. No
server, no domain, no Docker. Roughly 15 minutes.

You need only **two** environment variables. `APP_ORIGIN` is deliberately left
out — see step 6.

---

## Step 1 — Get an n8n Cloud instance

1. Open **https://n8n.cloud** and sign up. The trial needs no card.
2. Pick an instance name, e.g. `netfix`.
3. You get a URL like `https://netfix.app.n8n.cloud`.

**Copy that URL.** It is your `N8N_BASE_URL` in step 6.

n8n Cloud sets the webhook base URL automatically, so production webhooks are
already `https://netfix.app.n8n.cloud/webhook/<path>` — exactly the shape
NETFIX builds. Nothing to configure.

## Step 2 — Create the HMAC credential

The app and n8n sign every request with the same secret. n8n stores its copy in
a credential.

1. Left sidebar → **Credentials** → **Add credential** (top right).
2. Search for **Crypto** and pick it.
3. Fill in:
   - **Name:** `NETFIX HMAC secret`
   - **Hmac Secret:**
     ```
     4dea8b101c74fce35eaa43b9c1349758144ffd4231e24819b30ad1c4e8f61535
     ```
4. **Save.**

You will select this credential in three nodes in step 4.

## Step 3 — Import the workflow

The file is `docs/n8n-netfix-ocr.workflow.json` in this project.

**Easiest way — paste it:**

1. In v0, open `docs/n8n-netfix-ocr.workflow.json` in the file panel.
2. Select all, copy.
3. In n8n: **Workflows** → **Add workflow** (blank).
4. Click once on the empty canvas and press **Ctrl+V** (Cmd+V on Mac).

n8n recognises workflow JSON on the clipboard and builds all 16 nodes.

**Alternative:** Workflows → **⋯** (top right) → **Import from File** → pick the
`.json`.

## Step 4 — Three fixes after import

Imported workflows cannot carry credentials, so three nodes show a warning.

**4a. Select the credential in three nodes.** Open each of these and choose
`NETFIX HMAC secret` from the Credential dropdown:

- `HMAC inbound`
- `HMAC inbound ping`
- `HMAC outbound`

**4b. Set the callback URL.** Open `POST callback` and replace the URL with your
app origin:

```
https://netfix-ai-platform-development-qtlj9c4f.v0.build/api/n8n/callback
```

If you later publish NETFIX to a production domain, change this to that domain.

**4c. Check the two webhook nodes.** These settings must be exact:

| Node | HTTP Method | Path | Response Mode | Raw Body |
| --- | --- | --- | --- | --- |
| `Receive PDF` | POST | `bank-upload` | Using Respond Node | **ON** |
| `Receive ping` | POST | `ping` | Using Respond Node | **ON** |

**Raw Body is the one that silently breaks everything.** The signature is
computed over the exact request bytes; if n8n re-parses and re-serialises the
JSON, the bytes change and every request fails with
`Rejected: x-netfix-signature did not match`.

## Step 5 — Activate

Flip the **Active** toggle at the top right of the workflow.

NETFIX calls the *production* webhook URL. An inactive workflow only listens on
the `/webhook-test/` path, so NETFIX gets a 404 and reports *"The OCR gateway
did not accept the PDF."*

## Step 6 — Set two variables in v0

v0 → **Settings** button (top right) → **Vars** → add each one → save.

| Variable | Value |
| --- | --- |
| `N8N_BASE_URL` | `https://netfix.app.n8n.cloud` — your instance, **origin only** |
| `N8N_WEBHOOK_SECRET` | `4dea8b101c74fce35eaa43b9c1349758144ffd4231e24819b30ad1c4e8f61535` |

`N8N_BASE_URL` rules, both enforced in code:

- **No path, no trailing slash.** The app builds the target with
  `new URL('/webhook/bank-upload', base)`, which discards any path on `base`.
  `https://netfix.app.n8n.cloud` is right;
  `https://netfix.app.n8n.cloud/webhook` is wrong.
- **Must be `https://`.** `http://` is rejected outright with
  `Automation gateway requires HTTPS.`

**Do not set `APP_ORIGIN`.** Only `app/api/finance/route.ts` reads it, for the
CSRF allowlist — the callback route authenticates by HMAC signature, not by
origin. That route already trusts `V0_RUNTIME_URL`, `V0_BUILD_URL` and the
Vercel deployment hosts. Setting `APP_ORIGIN` switches it to strict mode
(`if (process.env.APP_ORIGIN) return false`), which disables the
x-forwarded-host fallback and can lock you out of the finance API in preview.
Set it only in production, to the exact public origin.

After saving, **restart the preview** so the dev server picks the variables up.

## Step 7 — Test

1. **Provider test first.** In NETFIX: Financial Intelligence → **Settings**
   tab → run the provider test. This exercises `/webhook/ping` and proves the
   secret matches in both directions. Expect *"The gateway confirmed this
   provider test."* If this fails, nothing else will — fix it before uploading.
2. **Upload a statement.** Use a **digital** PDF, not a scan or a photo. Press
   **Send PDF to OCR**. The row changes to `OCR pending <job>` and polls every
   15 seconds.
3. **Watch n8n.** Open the **Executions** tab and click the run. Expand
   `POST callback` — its response should be `{"accepted":true}`.
4. **Back in NETFIX** the statement becomes `OCR imported · review required` and
   the lines appear in the review table.

If a row gets stuck, press **Reset**. It returns to `Awaiting PDF extraction` so
you can dispatch again; a late callback for the abandoned job is rejected with
409 and cannot duplicate lines.

---

## The limitation you accepted

n8n's **Extract From PDF** reads a PDF's existing text layer. It is not OCR.

- Digital PDF exported from net banking → works.
- Scanned statement or a photo of paper → returns no text, and `Build lines`
  throws *"No text layer in this PDF - it is probably a scan."* The statement
  stays in `OCR pending`; press Reset.

When you need scans, deploy the PaddleOCR stack in `ocr/` and swap one node —
`ocr/README.md` ends with the exact steps.

## Tuning the parser for your bank

`Build lines` holds a generic regex expecting `<date> <narration> <amount>` on
one line. Real statements vary: separate debit/credit columns, `01/04/2026`
dates, a running balance after the amount.

Run one execution, open `Build lines`, look at the `text` the extractor
returned, and adjust the regex to match what you actually see. Two rules the
callback enforces:

- `amount` must be a **string** matching `/^-?\d{1,13}(\.\d{1,2})?$/`. Strip
  thousands separators — `"1,25,000.00"` fails, `"125000.00"` passes.
- `date` must be `YYYY-MM-DD`.

If nothing matches, the node throws rather than posting an empty callback.

---

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `OCR gateway is not configured.` | The two variables are not set, or the preview was not restarted after setting them. |
| `Automation gateway requires HTTPS.` | `N8N_BASE_URL` starts with `http://`. |
| `Gateway did not accept the request.` | Workflow not **Active**, or the webhook path is not exactly `bank-upload` / `ping`. |
| n8n: `Rejected: x-netfix-signature did not match` | **Raw Body** is off on the Webhook node, or the Crypto credential secret differs from `N8N_WEBHOOK_SECRET`. |
| n8n: `Credential is not set` | Step 4a — select `NETFIX HMAC secret` in all three HMAC nodes. |
| Callback returns 400 | A line failed validation — usually `amount` sent as a number instead of a string, or `timestamp` older than 5 minutes. |
| Callback returns 409 | The row was reset or already imported. Harmless; re-dispatch from NETFIX. |
| Callback never arrives | `POST callback` URL still says `YOUR-APP-URL`, or n8n Cloud cannot reach the preview URL. |
| `No text layer in this PDF` | The statement is a scan. Deploy `ocr/` for real OCR. |
| Provider test passes but uploads fail | The `bank-upload` webhook path is wrong, or that workflow is not active. |

## Rotating the secret

If the secret is ever exposed, generate a new one:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Then update **both** places — the v0 variable and the n8n Crypto credential —
and restart the preview. They must match exactly or every request 403s.
