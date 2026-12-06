# User guide: Help assistant and portal tours

The **Help** button sits at the bottom-right of every screen. It is available:
- in the Root Admin console;
- in every organisation's portal, for the administrator and for company users.

## 1. Ask a question

Click **Help** and type your question. Answers come in English by default. Choose another language in the **Answer language** list at the top of the panel (or in **Settings → My profile → Language**); the choice is remembered for your login.

| Language | How it works |
|---|---|
| English, Hinglish, हिन्दी (Hindi), தமிழ் (Tamil) | Built in. Works without the AI service. You can type the question in Hindi or Tamil script too. |
| Telugu, Kannada, Malayalam, Marathi, Gujarati, Bengali, Punjabi, Odia, Urdu (marked **AI**) | Need the AI service (`AI_GATEWAY_API_KEY`). Without it the answer comes in English with a short notice. |

In Hindi and Tamil, menu names match the translated menu; button names inside screens stay in English, in quotes, because those screens are still in English.

Some examples:
- "user ko active kaise kare"
- "rights kaise dete hai"
- "settings kahan hai"
- "kaunsa menu employees ka kaam karta hai"
- "Tally kaise connect kare"

![Help panel](../screenshots/help/org-02-help-panel.png)

Each answer contains:
- the steps, using the exact menu and button names shown on screen;
- **Open <menu>**, which opens that screen for you;
- **Show me**, which opens the screen and highlights the button being talked about;
- **Related**, which lists other help topics.

![Answer](../screenshots/help/org-03-answer.png)
![Show me](../screenshots/help/org-03-show-me.png)

### Answers depend on who is asking

**Root Administrator** gets answers about the platform:
- organisations, plans and billing;
- support sessions;
- email (SMTP);
- audit.

When a task is done inside an organisation, for example activating one of its users, the answer explains how to do it through **Organisations → Manage → Open organisation (support)**.

**Organisation administrator** gets answers about running the portal:
- users and logins, activating and suspending them;
- rights for each role and each user;
- settings and integrations;
- companies and employees;
- Excel import.

**Company user** gets answers about the screens they use.
- If something is done only by the administrator, such as adding users, the answer says so.
- If the user lacks a right, such as Export, the answer names the missing right.

![Company user](../screenshots/help/user-01-answer.png)

When the guide has no answer, the assistant says so and suggests how to rephrase the question. It never makes up menus or features.

## 2. Portal tour

New users see the offer **"New here? Take a quick tour"** the first time they sign in. You can restart the tour any time from **Help → Tour**.

![Tour offer](../screenshots/help/org-00-tour-offer.png)

The tour opens each menu in turn and highlights it with a short explanation.
- Move through it with **Next**, **Back** and **Skip tour**.
- The keyboard also works: the left and right arrow keys move between steps, and Esc closes the tour.

| Tour | Steps | What it shows |
|---|---|---|
| Root Admin console | 10 | Dashboard, Organisations, New organisation, Manage, Plans, Billing, Email, Audit, Help |
| Organisation administrator | 9 | Home, Organisation master, Employees, Import center, Integrations, User rights, Settings, Help |
| Company user | 6 | Home, Companies, Employees, Settings, Help |

![Root tour](../screenshots/help/root-05-tour-manage-an-organisation.png)
![Organisation tour](../screenshots/help/org-07-tour-user-rights.png)

## 3. PDF user guides

Click **Help → Guides** to download the user guides as PDF, with screenshots. Each person sees only the guides meant for them:

| Signed in as | Guides offered |
|---|---|
| Root Administrator | Root Administrator guide, organisation administrator guide, company user guide, test report |
| Organisation administrator | Organisation administrator guide, company user guide (to give to their users) |
| Company user | Company user guide |

![Guides](../screenshots/guide/org-12-help-guides.png)

The PDFs are in `docs/pdf/`. They are built from the Markdown files `docs/user-guide/guide-*.md` and `docs/testing/*.md`. After changing those files, rebuild the PDFs with:

```
node scripts/docs/build-pdfs.mjs
```

## 4. Using AI (optional)

The assistant works **without any AI service**. Its answers come from the built-in portal guide (`lib/help/content.ts`), which was written from the real screens.

If an AI Gateway key is configured on the server:
- the AI phrases the answer in the language of the question;
- the AI answers only from the same guide;
- if the AI call fails, the guide answer is shown instead.

Server settings in `.env`:

```
AI_GATEWAY_API_KEY=...            # optional
HELP_ASSISTANT_AI=on              # "off" = never call AI
HELP_ASSISTANT_MODEL=openai/gpt-6.1-sol-fast
```

Each answer shows its source at the bottom: "From the portal guide" or "AI answer from the portal guide".

**Limits and privacy:**
- Each person can ask up to 30 questions a minute.
- Questions are not stored.

## 5. Updating the guide

When a screen changes, edit `lib/help/content.ts`. It holds:
- the articles, with steps and the location of each on screen;
- the description of each menu;
- the tours.

Then run these checks:
- `scripts/tests/help-locators.mjs` checks that every "Show me" location still exists on screen.
- `scripts/tests/help-screens.cjs` checks that every tour step highlights its target.
