# PaddleOCR + n8n stack for NETFIX

> **Optional upgrade path — not required to get started.** The workflow in
> `docs/n8n-netfix-ocr.workflow.json` currently uses n8n's built-in *Extract
> From PDF*, which runs on n8n Cloud with no extra infrastructure. Deploy this
> stack when you need real OCR for scanned statements, or when you want to
> self-host n8n. The swap is a one-node change, described at the end of this
> file.

This folder is everything that runs **outside** the NETFIX app: an n8n instance,
a PaddleOCR service, and Caddy for automatic HTTPS. NETFIX posts a signed
webhook to n8n, n8n asks PaddleOCR to read the PDF, and n8n posts the extracted
lines back to NETFIX.

The contract between the two sides is documented in
[`../docs/n8n-ocr-gateway.md`](../docs/n8n-ocr-gateway.md). Read that if you
need to change payload shapes.

```
NETFIX (Vercel)  --signed POST-->  Caddy :443  -->  n8n  --internal-->  PaddleOCR
      ^                                                                      |
      |                                                                      |
      +---------------------- signed POST /api/n8n/callback -----------------+
```

PaddleOCR is Python and cannot run inside a Next.js serverless function, which
is why it lives here as its own container. It is **not** exposed to the
internet — only n8n can reach it, over the private compose network.

---

## What you need before starting

| Requirement | Why |
| --- | --- |
| A Linux server, Ubuntu 22.04+ | Any VPS works: Hetzner, DigitalOcean, AWS EC2, Oracle Free Tier |
| 4 GB RAM minimum, 8 GB comfortable | PaddlePaddle CPU inference plus n8n |
| ~10 GB free disk | The image is ~3 GB and models add ~150 MB |
| Docker + the Compose plugin | `curl -fsSL https://get.docker.com \| sh` |
| Ports 80 and 443 open | Caddy needs them to obtain the TLS certificate |
| A domain name | NETFIX refuses to call a non-HTTPS gateway, so a bare IP will not work |
| Your NETFIX app URL | Where n8n posts the results back |

A DNS record is mandatory. Create an `A` record for `n8n.yourdomain.com`
pointing at the server **before** you start the stack, or Caddy cannot validate
the domain and the certificate request fails.

---

## Step 1 — Put this folder on the server

Copy the whole `ocr/` directory up, then work inside it:

```bash
scp -r ocr/ you@your-server:~/netfix-ocr
ssh you@your-server
cd ~/netfix-ocr
```

## Step 2 — Create `.env`

```bash
cp .env.example .env
nano .env
```

Fill in four values:

| Key | What to put |
| --- | --- |
| `N8N_DOMAIN` | The hostname you pointed DNS at, e.g. `n8n.yourdomain.com`. No `https://`, no trailing slash. |
| `N8N_WEBHOOK_SECRET` | 64 hex characters. Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `OCR_API_KEY` | 48 hex characters. Generate: `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"` |
| `N8N_ENCRYPTION_KEY` | Generate once, then **never change it**: `node -e "console.log(require('crypto').randomBytes(24).toString('base64'))"` |

`N8N_WEBHOOK_SECRET` has to end up in **three** places: this `.env`, the Vercel
env var of the same name, and the n8n Crypto credential you create in step 5.
If any of the three differs, every request is rejected with a 403.

## Step 3 — Build and start

```bash
docker compose up -d --build
```

The first build downloads roughly 2 GB of Python packages, so give it several
minutes. Then PaddleOCR downloads its detection and recognition models on first
boot and warms the pipeline — the container reports `starting` (not `healthy`)
until that finishes, and n8n waits for it.

Watch it:

```bash
docker compose logs -f paddleocr
docker compose ps
```

Wait until `paddleocr` shows `healthy` and `n8n` shows `running`.

## Step 4 — Create your n8n account

Open `https://n8n.yourdomain.com` and set up the owner account. This is a local
n8n login, completely separate from your NETFIX login.

## Step 5 — Create the Crypto credential

n8n → **Credentials** → **Add credential** → search **Crypto**:

- Name: `NETFIX HMAC secret`
- Hmac Secret: the exact value of `N8N_WEBHOOK_SECRET` from your `.env`

Save. You will select this credential in three nodes.

## Step 6 — Import the workflow

Copy `docs/n8n-netfix-ocr.workflow.json` from the NETFIX repo to your machine,
then in n8n: **Workflows** → **⋯** (top right) → **Import from File**.

Three things to fix after import:

1. **Select the Crypto credential** in `HMAC inbound`, `HMAC inbound ping` and
   `HMAC outbound`. Imported workflows cannot carry credentials, so all three
   show a warning until you pick `NETFIX HMAC secret`.
2. **Set the callback URL.** Open `POST callback` and replace
   `https://YOUR-APP-URL/api/n8n/callback` with your real NETFIX origin, e.g.
   `https://netfix.vercel.app/api/n8n/callback`.
3. **Check the OCR URL.** `Call PaddleOCR` points at
   `http://paddleocr:8000/ocr`, which is correct for this compose stack. Leave
   it alone unless n8n runs somewhere else.

Then flip the **Active** toggle on. NETFIX calls the production webhook URL, so
an inactive workflow gives a 404 and the app reports *"The OCR gateway did not
accept the PDF."*

## Step 7 — Tell NETFIX where n8n lives

In v0: **Settings** (top right) → **Vars** → add each one → save. Or in the
Vercel dashboard: your project → **Settings** → **Environment Variables**.

| Variable | Value |
| --- | --- |
| `N8N_BASE_URL` | `https://n8n.yourdomain.com` — origin only, HTTPS only |
| `N8N_WEBHOOK_SECRET` | the same 64 hex characters as in `.env` |
| `APP_ORIGIN` | your NETFIX origin, e.g. `https://netfix.vercel.app` |

`N8N_BASE_URL` must have **no path and no trailing slash**. The app builds the
URL with `new URL('/webhook/bank-upload', base)`, which throws away any path on
`base`. It must also be `https://` — `http://` is rejected outright, so a
local n8n on `http://localhost:5678` can never work.

Redeploy (or restart the dev server) after adding them.

## Step 8 — Test

1. In NETFIX, open Financial Intelligence → **Settings** tab → run the provider
   test. That exercises `/webhook/ping` and proves the secret matches in both
   directions. You should see *"The gateway confirmed this provider test."*
2. Upload a statement PDF and press **Send PDF to OCR**. The row changes to
   `OCR pending <job>` and the queue polls every 15 seconds.
3. In n8n, open the **Executions** tab and click the run. Check the
   `POST callback` node — its response should be `{"accepted":true}`.
4. Back in NETFIX the statement becomes `OCR imported · review required` and the
   lines appear in the review table.

If a row gets stuck, press **Reset** on it. That returns it to
`Awaiting PDF extraction` so you can dispatch again; a late callback for the
abandoned job is rejected with 409 and cannot duplicate lines.

---

## Testing PaddleOCR on its own

Uncomment the `ports` block under `paddleocr` in `docker-compose.yml`, run
`docker compose up -d`, then:

```bash
source .env
base64 -w0 /path/to/statement.pdf | sed 's/.*/{"fileBase64":"&"}/' > /tmp/ocr.json
curl -sS -H "X-OCR-Key: $OCR_API_KEY" -H 'Content-Type: application/json' \
  --data @/tmp/ocr.json http://127.0.0.1:8000/ocr | head -c 3000
```

You get `{ ok, pageCount, pages[], text }`. `text` is the whole document in
reading order, one line per row — that is what the `Build lines` node parses.
Comment the port back out afterwards.

Health check without publishing anything:

```bash
docker compose exec paddleocr curl -fsS http://localhost:8000/healthz
```

---

## Tuning the parser for your bank

`Build lines` in the workflow holds a generic regex expecting

```
<date>  <narration>  <amount>
```

on one line. Real statements vary: some put debit and credit in separate
columns, some print the date as `01/04/2026`, some add a running balance after
the amount. Open the node, run one execution, look at the `text` PaddleOCR
returned, and adjust the regex to match what you actually see.

Two rules the callback enforces, so get them right in the parser:

- `amount` must be a **string** matching `/^-?\d{1,13}(\.\d{1,2})?$/`. Strip
  thousands separators: `"1,25,000.00"` fails, `"125000.00"` passes.
- `date` must be `YYYY-MM-DD`.

If nothing matches, the node throws rather than posting an empty callback, and
the statement stays in `OCR pending` until you press Reset.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `docker compose up` fails on `paddleocr` build | Not enough disk or RAM. The image needs ~3 GB free. |
| `paddleocr` never becomes healthy | First boot downloads models; allow 10 minutes. Check `docker compose logs paddleocr`. |
| Caddy has no certificate | DNS does not point at the server yet, or ports 80/443 are blocked. `docker compose logs caddy`. |
| NETFIX: `Automation gateway requires HTTPS.` | `N8N_BASE_URL` starts with `http://`. |
| NETFIX: `Gateway did not accept the request.` | Workflow not **Active**, or the path is not exactly `bank-upload` / `ping`. |
| n8n execution: `Rejected: x-netfix-signature did not match` | Crypto credential secret differs from `N8N_WEBHOOK_SECRET`, or **Raw Body** is off on the Webhook node. |
| `Call PaddleOCR` returns 403 | `OCR_API_KEY` in `.env` differs from what n8n sees. Restart n8n after changing `.env`: `docker compose up -d`. |
| Callback returns 400 | A line failed validation — usually `amount` sent as a number, or `timestamp` older than 5 minutes. |
| Callback returns 409 | The row was reset or already imported. Harmless; re-dispatch from NETFIX. |
| OCR text is garbage | The PDF is a low-quality scan. Raise `OCR_RENDER_SCALE` in the service environment (default 2.8 ≈ 200 dpi) and restart. |

## Updating

```bash
git pull            # or re-copy the folder
docker compose up -d --build
```

`N8N_ENCRYPTION_KEY` and the `n8n_data` volume persist, so your workflows and
credentials survive a rebuild.

---

## Switching the workflow from built-in extraction to PaddleOCR

The shipped workflow uses n8n's **Extract From PDF**, which needs no extra
infrastructure and works on n8n Cloud. It only reads a PDF's existing text
layer, so scanned statements come back empty and `Build lines` throws. Once this
stack is running, swap one node:

1. Delete `Extract PDF text`.
2. Add an **HTTP Request** node in its place:
   - Method `POST`
   - URL `http://paddleocr:8000/ocr` (self-hosted) or your public PaddleOCR URL
   - Header `X-OCR-Key` = your `OCR_API_KEY`
   - Body type JSON: `{{ JSON.stringify({ fileBase64: $json.fileBase64 }) }}`
   - Timeout `600000` ms
3. Change `Decode payload` to forward the base64 instead of building binary:
   return `fileBase64: payload.fileBase64` in `json`, and drop the
   `prepareBinaryData` call and the `binary` key.
4. `Build lines` needs no change — the PaddleOCR service returns the same `text`
   field, already regrouped into reading-order lines.

On n8n Cloud, `$env` is blocked (`N8N_BLOCK_ENV_ACCESS_IN_NODE` cannot be
changed), so paste `OCR_API_KEY` literally into the header rather than using
`{{ $env.OCR_API_KEY }}`.
