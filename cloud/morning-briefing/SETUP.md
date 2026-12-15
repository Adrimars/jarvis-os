# Jarvis OS — 24/7 Cloud Morning Briefing Setup Runbook

This runbook deploys the zero-cost, PC-independent Telegram Morning Briefing, urgent Gmail alerts, Saturday Weekend News Digest, and Sunday Weekly Review Prompt using **Google Apps Script** (`Europe/Istanbul`), a **read-only Notion Internal Integration**, and the **Telegram Bot API**.

> **Security Rule:** Never paste `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `NOTION_TOKEN`, `LINEAR_API_KEY`, or private `GMAIL_ALERT_SENDERS` addresses/domains into any file inside this repository or Git history. All secrets and private filter rules live exclusively in Google Apps Script **Project Settings → Script Properties**.

---

## Step 1 — Create Your Private Telegram Bot & Capture Chat ID

1. Open Telegram and start a chat with **[@BotFather](https://t.me/BotFather)**.
2. Send `/newbot` and follow the prompts:
   - Display name: e.g. `Jarvis Morning Briefing`
   - Username: must end with `bot`, e.g. `my_jarvis_briefing_bot`
3. Copy the HTTP API token BotFather gives you — this is your **`TELEGRAM_BOT_TOKEN`**.
4. Open a private chat with your brand-new bot in Telegram and send `/start` (or `Merhaba`).
5. In your browser, open the following URL (replacing `<TELEGRAM_BOT_TOKEN>` with your real token):
   ```text
   https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/getUpdates
   ```
6. Locate `"chat":{"id": 123456789, ...}` in the JSON response. That numeric ID is your **`TELEGRAM_CHAT_ID`**.
   - If `"result": []` is empty, send another message to your bot in Telegram and refresh the URL.

---

## Step 2 — Create a Strictly Read-Only Notion Integration

1. Go to **[Notion Integrations](https://www.notion.so/profile/integrations)** and click **New integration**.
2. Configure the integration:
   - **Name:** `Jarvis Briefing Reader`
   - **Associated workspace:** your personal Notion workspace containing `Jarvis OS`
   - **Type:** Internal
3. Under **Capabilities**, enable **Read content only**:
   - Checked: **Read content**
   - Unchecked: **Update content**, **Insert content**, **Read comments**, **Insert comments**
   - *(This enforces the read-only guarantee: due `4. Kendime Notlar` reminders repeat daily until you triage them interactively.)*
4. Click **Save**, then copy the **Internal Integration Secret** (`ntn_...` or `secret_...`) — this is your **`NOTION_TOKEN`**.
5. Grant scoped access strictly to `Jarvis OS`:
   - Open your **`Jarvis OS`** root page in Notion.
   - Click the **`•••`** menu (top right) → **Connections** → **Connect to** → select **`Jarvis Briefing Reader`**.
   - Do **not** connect it to legacy Notion pages outside `Jarvis OS`.

---

## Step 3 — Create the Google Apps Script Project & Paste Files

1. Go to **[script.google.com](https://script.google.com/)** signed in with your primary Google Calendar account (`your-email@gmail.com`).
2. Click **New project** and rename it to **`Jarvis OS Morning Briefing`**.
3. Enable the manifest file:
   - Click **Project Settings** (gear icon on the left sidebar).
   - Check **"Show `appsscript.json` manifest file in editor"**.
4. Return to the **Editor** (`<>`) tab, delete the default `Code.gs` content (or rename `Code.gs` to `Main.gs`), and create/paste all **10 files** from `cloud/morning-briefing/`:

| Apps Script File | Local Source File |
| :--- | :--- |
| `appsscript.json` | `cloud/morning-briefing/appsscript.json` |
| `Config.gs` | `cloud/morning-briefing/Config.gs` |
| `NotionClient.gs` | `cloud/morning-briefing/NotionClient.gs` |
| `LinearClient.gs` | `cloud/morning-briefing/LinearClient.gs` |
| `GmailClient.gs` | `cloud/morning-briefing/GmailClient.gs` |
| `CalendarClient.gs` | `cloud/morning-briefing/CalendarClient.gs` |
| `NewsClient.gs` | `cloud/morning-briefing/NewsClient.gs` |
| `Formatter.gs` | `cloud/morning-briefing/Formatter.gs` |
| `TelegramClient.gs` | `cloud/morning-briefing/TelegramClient.gs` |
| `Main.gs` | `cloud/morning-briefing/Main.gs` |

   *(When clicking **+** → **Script** in the Apps Script editor, type the base name without `.gs`, e.g. `Config`, `NotionClient`, `LinearClient`, `GmailClient`, `CalendarClient`, `NewsClient`, `Formatter`, `TelegramClient`, `Main` — Apps Script appends `.gs` automatically.)*
5. Click **Save** (`Ctrl+S`).
   - *(Optional CLI alternative — `clasp`):* If you prefer one-command deploys instead of manual copy-paste, install `@google/clasp`, run `clasp login`, create a gitignored `.clasp.json` pointing `rootDir` to `cloud/morning-briefing` with your Apps Script `scriptId`, and run `clasp push` whenever `.gs` files change.

---

## Step 4 — Configure Script Properties (Zero Hardcoded Secrets)

1. Open **Project Settings** (gear icon) → scroll to **Script Properties** → click **Add script property**.
2. Add the following **5 properties** (exact key names, no surrounding quotes):

| Property Key | Value Source |
| :--- | :--- |
| `TELEGRAM_BOT_TOKEN` | BotFather HTTP API token from Step 1 |
| `TELEGRAM_CHAT_ID` | Numeric private chat ID from Step 1 |
| `NOTION_TOKEN` | Read-only integration secret from Step 2 |
| `NOTION_TASKS_DB_ID` | `notion.databases.tasksWeeklyTracker.databaseId` in `config/jarvis-config.json` |
| `NOTION_NOTES_DB_ID` | `notion.databases.kendimeNotlar.databaseId` in `config/jarvis-config.json` |

3. *(Optional — Linear Integration)* To include your assigned due/overdue Linear issues in the `08:00` morning briefing:
   - In Linear, open **Settings → Security & Access → Personal API keys** (or **Account → API**) and click **New API key** (read-only briefing usage; never commit the key).
   - Add these optional properties in **Project Settings → Script Properties**:

| Property Key | Value Source |
| :--- | :--- |
| `LINEAR_API_KEY` | Linear Personal API Key (`lin_api_...`) |
| `LINEAR_LOOKAHEAD_DAYS` | Optional integer days ahead to include (default: `3`) |

   *(If `LINEAR_API_KEY` is omitted or blank, Linear is skipped cleanly and the rest of the morning briefing runs normally.)*

4. *(Optional — Gmail Urgent Alerts & Morning Unread Summary)* Gmail runs strictly read-only via `https://www.googleapis.com/auth/gmail.readonly` (it never sends, archives, or marks messages as read) and excludes bulk newsletters (`List-Unsubscribe`), `category:promotions`, and `category:social` for non-VIP, non-starred messages. **VIP senders and starred messages bypass `List-Unsubscribe`** so recruiting/ATS portals and university announcement systems are never silently dropped. Add any of these optional properties in **Project Settings → Script Properties**:

| Property Key | Value Source |
| :--- | :--- |
| `GMAIL_ALERT_ENABLED` | Optional boolean (`true` or `false`; default: `true`). Set `false` to skip Gmail in both `08:00` briefings and triggers |
| `GMAIL_ALERT_SENDERS` | Comma-separated private VIP email addresses or domains (e.g. `advisor@university.edu, careers.example.com`) |
| `GMAIL_ALERT_KEYWORDS` | Optional comma-separated urgent terms (Turkish diacritic- and ASCII-tolerant); defaults to `internship,staj,interview,mülakat,deadline,exam,sınav,acil,urgent` when omitted or blank |
| `GMAIL_ALERT_INCLUDE_IMPORTANT` | Optional boolean (`true` or `false`; default: `false`). Keep `false` to avoid noise from Gmail's automatic importance ML label; set `true` to alert on all `is:important` unread threads |
| `GMAIL_ALERT_INTERVAL_MINUTES` | Optional trigger interval in minutes (`1`, `5`, `10`, `15`, or `30`; default: `15`) |

   *(Setting `GMAIL_ALERT_KEYWORDS` replaces the default list, so include any default terms you still want to match. `GmailClient.gs` also auto-manages a bounded `ALERTED_GMAIL_IDS` property of up to 100 message IDs — committed only after Telegram delivery succeeds — to prevent duplicate Telegram pings. After changing `GMAIL_ALERT_ENABLED` or `GMAIL_ALERT_INTERVAL_MINUTES`, re-run `setupTriggers()`.)*

5. *(Optional — Weekend News Digest Feed Overrides)* The Saturday `10:00` TRT digest uses curated zero-cost public RSS/Atom feeds out of the box across all 5 categories (`Teknoloji & AI`, `Ekonomi`, `Türkiye Gündemi`, `Dünya Siyaseti`, `Bilim`) with zero API keys required. To override specific categories, optionally set:

| Property Key | Value Source |
| :--- | :--- |
| `NEWS_FEEDS_JSON` | Optional JSON object mapping category names to `[{"name": "...", "url": "https://..."}]` arrays |

   *(Any omitted category keeps its built-in default feeds; malformed JSON falls back safely to defaults.)*

6. Click **Save script properties**.

---

## Step 5 — Authorize, Install Triggers & Run Live Tests

1. Return to **Editor** (`<>`) and open `Main.gs`.
2. In the top toolbar function selector, select **`setupTriggers`** and click **Run**.
3. Complete Google's one-time (or scope-upgrade) OAuth consent screen:
   - Click **Review permissions** → choose your Google account.
   - If you are upgrading an existing Apps Script project from Phase 2, adding `https://www.googleapis.com/auth/gmail.readonly` in `appsscript.json` will prompt a one-time OAuth re-authorization for read-only Gmail access.
   - If Google shows "Google hasn't verified this app" (standard for personal Apps Script projects), click **Advanced** → **Go to Jarvis OS Morning Briefing (unsafe)** → **Allow**.
   - Verify the requested scopes match our minimal manifest: read-only Google Calendar, read-only Gmail (`gmail.readonly`), external URL requests, and Apps Script triggers.
4. Open the **Triggers** (alarm clock icon on the left sidebar) and confirm **exactly 4 active time-driven triggers** (or **3** if `GMAIL_ALERT_ENABLED=false`):
   - `sendMorningBriefing` — Day timer, `08:00` (`Europe/Istanbul`)
   - `sendWeeklyReviewPrompt` — Week timer, every **Sunday** at `20:00` (`Europe/Istanbul`)
   - `checkUrgentEmails` — Minutes timer, every `15` minutes (or configured `GMAIL_ALERT_INTERVAL_MINUTES`)
   - `sendWeekendNewsDigest` — Week timer, every **Saturday** at `10:00` (`Europe/Istanbul`)
5. Return to **Editor** (`<>`) → `Main.gs` and run live tests:
   - Select **`testBriefingNow`** → click **Run** → verify the Turkish morning briefing (including the unread urgent Gmail summary section) arrives cleanly on your Telegram phone app.
   - Select **`testWeekendNewsNow`** → click **Run** → verify the clickable 5-category Turkish weekend news digest arrives cleanly on Telegram.
   - Select **`testWeeklyPromptNow`** → click **Run** → verify the Sunday weekly review Turkish prompt arrives cleanly on Telegram.
   - Select **`testUrgentEmailCheckNow`** → click **Run** after receiving an unread test email matching a VIP sender or urgent keyword (without `List-Unsubscribe` or Promotions category) → verify an instant Turkish Telegram alert arrives, then run **`testUrgentEmailCheckNow`** a second time immediately and confirm zero duplicate alerts are sent.

---

## Step 6 — Verify Fault-Tolerant Partial Delivery (One-Time Check)

Confirm that a failure in one data source never suppresses the rest of your morning briefing:

1. In **Project Settings → Script Properties**, copy down your valid `NOTION_NOTES_DB_ID`, then temporarily change its value to `00000000-0000-0000-0000-000000000000` and click **Save script properties**.
2. Open `Main.gs` and run **`testBriefingNow`**.
3. Verify Telegram still receives your **Calendar** and **Tasks** sections cleanly, plus a **`⚠️ Sistem Notu`** footer reporting the `Notion Kendime Notlar` error.
4. Immediately restore the valid `NOTION_NOTES_DB_ID` from `config/jarvis-config.json`, click **Save script properties**, and re-run **`testBriefingNow`** to verify the clean briefing returns without `⚠️ Sistem Notu`.

---

## Troubleshooting

- **`Missing required Script Properties: ...`**: Double-check exact uppercase spelling of all 5 keys in **Project Settings → Script Properties**.
- **`Notion API query failed (HTTP 404)`**: Either the database UUID is wrong (`databaseId` vs `dataSourceId` — always use `databaseId` without `collection://`) or `Jarvis Briefing Reader` is not connected to the `Jarvis OS` root page.
- **`Notion API query failed (HTTP 401)`**: Verify `NOTION_TOKEN` has no extra characters and belongs to the active `Jarvis Briefing Reader` integration.
- **`Telegram sendMessage failed (HTTP 400): chat not found`**: Make sure you sent `/start` to your bot from the Telegram account matching `TELEGRAM_CHAT_ID`.
- **`Linear API query failed (HTTP 401)`**: Verify `LINEAR_API_KEY` is a valid Linear Personal API Key (`lin_api_...`) with no extra spaces or `"Bearer "` prefix.
- **`GmailApp` permission / scope errors**: Confirm `"https://www.googleapis.com/auth/gmail.readonly"` is saved in `appsscript.json`, then run `setupTriggers()` or `testUrgentEmailCheckNow()` from the editor to approve the updated read-only Gmail OAuth scope.
- **RSS feed warnings in `⚠️ Sistem Notu`**: A single temporarily unreachable RSS/Atom feed is isolated per feed so the rest of the 5-category weekend news digest still delivers. If a custom feed persistently fails, inspect or remove it from `NEWS_FEEDS_JSON` in **Script Properties**.
- **Duplicate briefings or alerts**: Re-run `setupTriggers()` once — it automatically deletes old triggers for all managed handlers before creating the exact 4 triggers. If an email alert unexpectedly repeats, verify `ALERTED_GMAIL_IDS` is not being manually cleared in **Script Properties**.
