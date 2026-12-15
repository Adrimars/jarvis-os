---
name: daily-weekly-planner
description: >-
  Run Turkish daily check-ins, weekly planning, Sunday weekly reviews, Google
  Calendar alignment, and Notion Kendime Notlar triage. Use whenever the user
  asks to plan their day or week, review tasks/reminders, triage Kendime
  Notlar, or run the Sunday/weekly review.
---

# Daily & Weekly Planner

Coordinate Google Calendar (primary calendar) with Notion `Jarvis OS` (`1. Core Identity`, `2. Now`, `3. Tasks & Weekly Tracker`, `4. Kendime Notlar`), optional Linear assigned issues, and optional urgent Gmail triage to run crisp Turkish daily check-ins and weekly reviews.

## Setup — Read Registry First

Read [`config/jarvis-config.json`](../../../config/jarvis-config.json) before querying Notion, Calendar, or Google Drive:
- `notion.pages.coreIdentity.pageId`, `notion.pages.now.pageId`
- `notion.databases.tasksWeeklyTracker` (`databaseId`, `dataSourceId`)
- `notion.databases.kendimeNotlar` (`databaseId`, `dataSourceId`)
- `googleDrive.jarvisRootFolderId`, `googleDrive.studyFolderId`, `googleDrive.domainFolders` (non-study shared folders such as `Travel`, `Personal`, `Inbox`)
- `briefing.timezone` (`Europe/Istanbul`) and `briefing.calendarScope` (`primary`)

Keep `6. Long-Term Archive` out of context unless archiving approved items through `memory-keeper` or answering an explicit historical question. If one source fails (e.g., Calendar auth expired), report the gap clearly and continue with the remaining sources.

---

## Workflow 1 — Daily Check-In & `Kendime Notlar` Triage

1. **Load personal context (Layers 0–1):** Fetch `1. Core Identity` and `2. Now (Active Context)` via `notion-fetch` to honor the user's tone, peak focus hours, and top 3 active focuses.
2. **Load today's schedule:** Use the installed `gcalendar` skill/CLI to list today's events on the **primary** calendar in `Europe/Istanbul` time.
3. **Query open tasks:** Query `3. Tasks & Weekly Tracker` via `notion-query-data-sources` for items where `Status != Tamamlandı` — focusing on tasks due today, overdue tasks, `Devam Ediyor` items, and high-priority `Haftalık` goals.
4. **Query active notes:** Query `4. Kendime Notlar` via `notion-query-data-sources` for items where `Status = Aktif`. Highlight notes with **`Remind Date <= Today`** first (these repeat in the read-only 08:00 TRT Telegram briefing until triaged), followed by other unreviewed `Aktif` notes.
5. **Check Linear & urgent Gmail (when connected):**
   - **Linear (read-only):** If the Linear MCP server is connected, check open assigned issues due soon, overdue, or `In Progress` (`whoami` / `list_issues`) so active project work stays unified with Notion tasks.
   - **Gmail (read-only):** If the `gmail` skill/CLI is available and relevant to today's check-in, inspect recent unread starred/urgent emails from the past 24 hours (`is:unread newer_than:1d -category:promotions -category:social`) and surface only actionable items needing a reply or follow-up.
   - If either source is unavailable or unauthenticated, note the gap briefly and continue without blocking the daily plan.
6. **Auto-discover shared Drive files (on demand):** Whenever today's calendar events, tasks, trips, or `Kendime Notlar` involve itineraries, tickets, forms, or shared documents (without a pasted link), check `googleDrive.jarvisRootFolderId` and `googleDrive.domainFolders` (e.g., `Travel`, `Personal`, `Inbox`) via `gdrive readonly ls <folderId> --max 0 --json` or `gdrive readonly search --parent-id <folderId> --name-contains "<keyword>" --json`. Download/export to scratch only if content inspection is needed, and clean up temporary scratch files afterward.
7. **Present the Turkish Daily Plan:** Deliver a concise, scannable plan with:
   - **Günün Takvimi & Odak Blokları:** Calendar commitments plus realistic deep-work slots aligned with the user's energy rhythm.
   - **Öncelikli Görevler & Gecikenler:** Ordered top tasks for today across Notion (and Linear if active), flagging overdue items clearly.
   - **Acil E-posta & Takip Gerektirenler:** Include only if actionable urgent emails were found.
   - **Vadesi Gelen & Aktif `Kendime Notlar`:** Numbered list ready for quick triage.
8. **Triage `4. Kendime Notlar` interactively:** For each due or unreviewed note, propose concrete actions and execute only confirmed updates via Notion MCP:
   - **Şimdi ele al** — act on it during the session.
   - **Ertele** — update `Remind Date` (`notion-update-page`) to a new `YYYY-MM-DD`.
   - **Göreve dönüştür** — create a linked task row in `3. Tasks & Weekly Tracker` (`notion-create-pages`) and update the note's `Status` to `Tamamlandı` or `Arşiv`.
   - **Durumu kapat** — update `Status` to `Hatırlatıldı`, `Tamamlandı`, or `Arşiv` (changing away from `Aktif` stops it from repeating in tomorrow's 08:00 TRT briefing).

---

## Workflow 2 — Weekly Planning & Closure (Sunday / Weekly Review)

Run this workflow **agent-driven (zero manual Notion editing by the user)**: scan all sources automatically first, present only concise decision questions (using `ask_question` or numbered choices), and execute every confirmed Notion and Drive update yourself.

1. **Review past week's tasks (Notion + Linear):** Query `3. Tasks & Weekly Tracker` for `Scope = Haftalık` (plus any overdue `Günlük` items), and check open/overdue assigned Linear issues if Linear MCP is connected. Summarize completed wins in Turkish, and ask the user only for quick decisions on unfinished Notion items — carry over (`Due Date` / `Status: Ertelendi`), complete (`Tamamlandı`), or drop — then apply all confirmed Notion updates directly.
2. **Sweep `4. Kendime Notlar` & Drive `Inbox`:** Surface all `Status = Aktif` notes (due reminders first), ask quick triage decisions, and apply confirmed updates directly using Workflow 1 Step 8. If `googleDrive.domainFolders.Inbox` exists, check for unfiled drops via `gdrive readonly ls <inboxId> --max 0 --json` and propose moving them to the right `domainFolders` or `courseFolders` entry via `gdrive mutate mv`.
3. **Inspect the next 7 days on Calendar & Drive docs:** Use the `gcalendar` skill/CLI to read the next 7 days on the **primary** calendar (`Europe/Istanbul`). Highlight dense days, deadlines, exams/presentations, trips, and potential conflicts; pull supporting itineraries, tickets, or shared docs from `googleDrive.jarvisRootFolderId` / `domainFolders` when relevant, then propose next week's top `Haftalık` tasks and create/update confirmed rows in `3. Tasks & Weekly Tracker`.
4. **Run Layer 1 memory hygiene:** Invoke the [`memory-keeper`](../memory-keeper/SKILL.md) skill (Workflow 3 — Anti-Staleness Archival Sweep) on `2. Now (Active Context)` to propose archiving completed or >30-day unverified items into `6. Long-Term Archive`, execute approved moves, and refresh `Last Reviewed: YYYY-MM-DD` on all verified sections.
5. **Sync Gemini summary if context shifted:** If Top 3 Active Focuses or major context in `2. Now (Active Context)` changed meaningfully during the review, invoke [`gemini-sync`](../gemini-sync/SKILL.md) to refresh `exports/gemini-profile.md` and `Jarvis-Gemini-Profile` on Google Drive.

---

## Database Schema Reference (PRD §5.1)

Use exact English property names and Turkish Select options when creating or updating rows:

### `3. Tasks & Weekly Tracker`
- `Task` (Title)
- `Status` (Select): `Yapılacak` | `Devam Ediyor` | `Tamamlandı` | `Ertelendi`
- `Scope` (Select): `Günlük` | `Haftalık` | `Dönemlik`
- `Priority` (Select): `Yüksek` | `Orta` | `Düşük`
- `Area` (Select): `Ders` | `Kişisel` | `Planlama` | `Sağlık` | `Diğer`
- `Due Date` (Date: `YYYY-MM-DD`)
- `Notes` (Rich Text)

### `4. Kendime Notlar`
- `Note` (Title)
- `Type` (Select): `Hatırlatma` | `Fikir` | `Karar` | `Kişisel Not`
- `Status` (Select): `Aktif` | `Hatırlatıldı` | `Tamamlandı` | `Arşiv`
- `Remind Date` (Date: `YYYY-MM-DD`, optional)
- `Tags` (Multi-select)

---

## Completion Criteria

A planner run is complete only when:
- Layers 0–1, primary Google Calendar, `3. Tasks & Weekly Tracker`, and `4. Kendime Notlar` were consulted (or any unavailable source was explicitly reported).
- Every due `Status = Aktif` note (`Remind Date <= Today`) was surfaced for triage and only user-confirmed Notion writes were applied.
- For weekly reviews, next 7 days of Calendar were checked, `memory-keeper` stamped `Last Reviewed: YYYY-MM-DD` on `2. Now`, and `gemini-sync` ran whenever top focuses or active context changed meaningfully.
