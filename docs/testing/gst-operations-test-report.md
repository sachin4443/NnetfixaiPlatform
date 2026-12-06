# GST engine operations — test report

Covers the follow-up points: official law text, source monitoring, notifications (publish = step 20), filing evidence,
backup / restore drill, Root system health, AI provider. Synthetic SAMPLE data only.

Run: `ORG_EMAIL=… ORG_PASSWORD=… ROOT_EMAIL=… ROOT_PASSWORD=… node scripts/tests/gst-operations.test.mjs`
(`LIVE_SOURCES=off` skips the live CBIC scan).

Result: **32/32 passed**. Regression: `gst-intelligence.test.mjs` 25/25, `ask-netfix.test.mjs` 10/10,
help translations 178/178.

| ID | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| OPS-01 | Organisation administrator signs in | 200 | 200 | PASS |
| OPS-02 | Official text catalogue lists the Acts | >=10 entries | 11 | PASS |
| OPS-03 | CGST Act as enacted is loaded section by section | >=160 sections | 171 | PASS |
| OPS-04 | IGST, UTGST, Cess and Constitution texts are loaded | >=6 texts | 6 | PASS |
| OPS-05 | Loading the same text again changes nothing | alreadyLoaded | true | PASS |
| OPS-06 | Only official government hosts can be fetched | 400 | 400 | PASS |
| OPS-07 | Ask Netfix quotes the official text of Section 16(2)(c) | actually paid | quoted | PASS |
| OPS-08 | The quote stops before the amendment footnote | no footnote | no footnote | PASS |
| OPS-09 | A clause missing from the loaded consolidation is reported, not invented | not in the loaded official text | reported | PASS |
| OPS-10 | A judgment is stored unverified with a review case | 201 · review case | 201 · review case | PASS |
| OPS-11 | A verified expert approves the judgment | APPROVED | APPROVED | PASS |
| OPS-12 | The approved judgment is found by search | judgment | judgment | PASS |
| OPS-13 | Official sources have monitoring settings | >=10 monitored | 12 | PASS |
| OPS-14 | The scheduler is running in the server | true | true | PASS |
| OPS-15 | A non-government listing page is refused | 400 | 400 | PASS |
| OPS-16 | Checks more often than every 15 minutes are refused | 400 | 400 | PASS |
| OPS-17 | Scanning CBIC reads the official listing (live) | OK · links | OK · 651 | PASS |
| OPS-18 | Notifications list (judgment review case among them) | REVIEW_CASE | REVIEW_CASE | PASS |
| OPS-19 | Mark all read clears the unread count | 0 | 0 | PASS |
| OPS-20 | Notifications need a sign-in | 401 | 401 | PASS |
| OPS-21 | Publishing notifies users with source, status and affected modules (step 20) | Modules: … | notified | PASS |
| OPS-22 | The publish notification opens the update queue | Automatic Legal Updates|Update queue | Automatic Legal Updates|Update queue | PASS |
| OPS-23 | A malformed ARN is refused | 400 | 400 | PASS |
| OPS-24 | Acknowledgement recorded; the ARN in the PDF matches | 201 · match | 201 · true | PASS |
| OPS-25 | A different ARN in the file is flagged | false | false | PASS |
| OPS-26 | A malformed CPIN is refused | 400 | 400 | PASS |
| OPS-27 | The stored acknowledgement downloads as PDF | application/pdf | application/pdf | PASS |
| OPS-28 | Filing through MCP stays blocked | isError | true | PASS |
| OPS-29 | Root system health covers database, backup, drill, monitor, reviews, MCP, AI | all checks | database,backup,drill,orgdb,monitor,reviews,mcp,ai | PASS |
| OPS-30 | Health output has no secrets | clean | clean | PASS |
| OPS-31 | An organisation administrator cannot read platform health | 403 | 403 | PASS |
| OPS-32 | The cron endpoint is closed without CRON_SECRET | 401/404 | 404 | PASS |

## Other checks

* Backup: `node scripts/ops/backup.mjs` — 12 databases (master, default, 10 organisations) and uploaded files, SHA-256 manifest.
* Restore drill: `node scripts/ops/restore.mjs --drill` — every database restored into a temporary database, checked, dropped: passed.
* Live monitor: CBIC central-tax listing read (651 links as baseline); a new notification (95/2020-Central Tax) was
  downloaded from cbic-gst.gov.in, parsed and queued for expert review, with a MEDIUM notification; a dead link on the
  publisher's page (HTTP 404) was recorded as FAILED.
* Scheduler: on its first run it loaded the bundled official Acts into every organisation without them and scanned
  all monitored sources. Sources whose sites are not reachable from the test server (taxinformation.cbic.gov.in,
  egazette, e-Courts, India Code, GSTAT) show as FAILING with the reason in Source health.
* UI (Playwright): bell → notification opens its submenu; Official law text, Case law, Monitored sources, Source health,
  Filing evidence, Root → System health — no console errors.
