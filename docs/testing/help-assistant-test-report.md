# Test report — Help assistant and portal tours

Date: 2026-12-06 · Production build (`next build` + `next start`) · real sign-ins for Root Administrator, MARG administrator and a company user with limited rights. No AI key configured, so answers come from the built-in guide (the AI path falls back to it on any error).

| Check | Result |
|---|---|
| API: questions for root / organisation admin / company user, Hinglish + English, rights notes, "who does it", unknown question, 401/400/429 (`help-assistant.test.mjs`) | **31/31** |
| Every article's "Open / Show me" location exists on the real screen (`help-locators.mjs`) | **31/31** |
| Every tour step highlights its target — root 10 steps, organisation admin 9, company user 6 (`help-screens.cjs`) | **25/25 steps** |
| User rights regression (`user-rights-api.test.mjs`) | 24/24 |

Found and fixed while testing: the "add user" article named the dialog title instead of the real "Add user" button; the Tally article now opens the Tally tab first; a company user asking an administrator-only task no longer gets buttons for unrelated screens.

Not covered: the AI-phrased answer path (no AI Gateway key in the test environment).

## API scenarios

| ID | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| HA-01 | Root, organisation administrator and company user sign in | 200/200/200 | 200/200/200 | PASS |
| HA-02 | No session: refused | 401 | 401 | PASS |
| HA-03 | Empty question refused | 400 | 400 | PASS |
| HA-04 | Root: "Nayi organisation kaise banaye?" | root-create-organisation | 200 root-create-organisation | PASS |
| HA-05 | Root: "organisation ko active kaise kare" | root-activate-organisation | 200 root-activate-organisation | PASS |
| HA-06 | Root: "plan ya expiry kaise badle" | root-plans/root-subscription | 200 root-subscription | PASS |
| HA-07 | Root: "admin ka password bhool gaya" | root-reset-admin | 200 root-reset-admin | PASS |
| HA-08 | Root: "where do I record a payment for an invoice" | root-billing | 200 root-billing | PASS |
| HA-09 | Root: "SMTP kahan set kare?" | root-smtp | 200 root-smtp | PASS |
| HA-10 | Root: activating an organisation's user → support session explained | Open organisation (support) | Manage → Users me sab users, unka role, status aur last login dikhta hai. User k | PASS |
| HA-11 | Organisation admin: "user ko active kaise kru" | org-activate-user | 200 org-activate-user | PASS |
| HA-12 | Organisation admin: "rights kaise dete hai" | org-user-rights | 200 org-user-rights | PASS |
| HA-13 | Organisation admin: "mujhe kisi user ko delete ka right dena hai" | org-user-rights | 200 org-user-rights | PASS |
| HA-14 | Organisation admin: "portal ki setting kha hai" | org-settings | 200 org-settings | PASS |
| HA-15 | Organisation admin: "naya user kaise add kare" | org-add-user | 200 org-add-user | PASS |
| HA-16 | Organisation admin: "Tally kaise connect kare" | org-tally | 200 org-tally | PASS |
| HA-17 | Organisation admin: "excel se employees import karna hai" | org-import | 200 org-import | PASS |
| HA-18 | Organisation admin: "how do I create a custom role" | org-roles | 200 org-roles | PASS |
| HA-19 | Answer carries steps and the screen to open (User rights → Users) | nav=User rights click=Users | {"nav":"User rights","click":"Users"} | PASS |
| HA-20 | Hinglish question → Hinglish answer | hinglish + "dabaiye" | hinglish User rights → Users me user ko kholiye aur "Activate" ya "Su | PASS |
| HA-21 | English question → English answer | en | en User rights → Users → open the user → Activate / Suspend.  1 | PASS |
| HA-22 | "Where is …" answered with the menu | GST intelligence | GST intelligence | PASS |
| HA-23 | Which menu does what: Employees | Employees | Employees | PASS |
| HA-24 | Organisation admin asking a Root-only task → told who does it | Root Administrator | "Nayi organisation kaise banayein" — ye platform (Root Administrator) karta hai. Unse samp | PASS |
| HA-25 | Company user asking an administrator task → "your administrator does this" | administrator | "Naya user kaise add karein aur login kaise banayein" — ye kaam aapke organisation adminis | PASS |
| HA-26 | Company user without Export right → told which right is missing | rightNote | You need the "export" right on "Employee records". Ask your organisation administrator. | PASS |
| HA-27 | Company user: own password | org-own-password | org-own-password | PASS |
| HA-28 | Company user: missing button explained | org-no-access | org-no-access | PASS |
| HA-29 | Unknown question: honest "not found" with a hint (no invented answer) | not found | I could not find that in the guide. Try naming the feature o | PASS |
| HA-30 | Without an AI key the answer comes from the guide | guide | guide | PASS |
| HA-31 | More than 30 questions a minute → 429 | 429 | 429 | PASS |
