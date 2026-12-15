# Jarvis OS — Root Operating Contract

Jarvis OS is a Personal Context OS and Second Brain. Notion (`Jarvis OS`) is the single source of truth for personal memory and operational tracking; this local workspace holds the operating contract, modular Antigravity skills, non-secret ID registry (`config/jarvis-config.json`, copied locally from `config/jarvis-config.example.json`), exports, and cloud briefing source.

## Workspace Map & Single Source of IDs

Always read [`config/jarvis-config.json`](config/jarvis-config.json) (gitignored local copy of [`config/jarvis-config.example.json`](config/jarvis-config.example.json)) before querying Notion or syncing Google Drive — it is the **single source of truth** for all live Notion page/database/data-source IDs, Google Drive file and shared hub folder IDs, and briefing settings. Read exact root page, child page, database (`databaseId`), and MCP data-source (`dataSourceId`) IDs, plus `googleDrive` hub IDs (`jarvisRootFolderId`, `studyFolderId`, `courseFolders`, `domainFolders`), from `config/jarvis-config.json` rather than hardcoding them in prompts or scripts. If an ID field is empty (`""`) or the local config file does not exist yet, report that hub setup has not populated it yet instead of guessing IDs.

| Path | Role |
| :--- | :--- |
| `config/jarvis-config.example.json` | Tracked template for non-secret Notion IDs, Google Drive IDs, and briefing config |
| `config/jarvis-config.json` | Local gitignored registry populated with your live Notion and Google Drive IDs |
| `.agents/skills/` | Modular Antigravity skills (`study-tutor`, `memory-keeper`, `daily-weekly-planner`, `gemini-sync`) |
| `study/` | Local drop-in study materials (binary decks gitignored; Markdown notes trackable) |
| `exports/` | Generated portable outputs, including `exports/gemini-profile.md` |
| `cloud/morning-briefing/` | Google Apps Script source for the 24/7 Telegram morning briefing, urgent Gmail alerts, weekend news digest, and Sunday review prompt |
| `tests/morning-briefing/` | Node.js `vm` unit tests for the Google Apps Script modules (`node --test`) |
| `docs/` | Setup runbooks for multi-AI surfaces |

### Shared Google Drive Hub (`googleDrive.jarvisRootFolderId`)

- **Shared Cloud Files Root:** `googleDrive.jarvisRootFolderId` (the `Jarvis` Drive root folder) is the centralized cloud file root across all workflows — course decks and slides live under `googleDrive.studyFolderId` (`courseFolders`), while cross-workflow shared folders (such as `Travel`, `Personal`, `Inbox`) live under `googleDrive.domainFolders`.
- **Auto-Discovery First:** Whenever the user references a course deck, trip itinerary, ticket, or dropped file without pasting a URL, resolve IDs from `config/jarvis-config.json` and browse via `gdrive readonly ls` / `gdrive readonly search` instead of asking for links.

## 4-Layer Memory Protocol

Notion `Jarvis OS` maintains a strict **6-item root footprint** (`1.` through `6.`). Keep the root uncluttered and leave legacy Notion pages outside `Jarvis OS` untouched.

| Layer | Notion Item | Config Path (`config/jarvis-config.json`) | Loading Policy |
| :--- | :--- | :--- | :--- |
| **Layer 0** | `1. Core Identity` (Page) | `notion.pages.coreIdentity` | **Always load** at the start of personal planning, study, or context-dependent tasks |
| **Layer 1** | `2. Now (Active Context)` (Page) | `notion.pages.now` | **Always load** alongside Layer 0 for current focus, courses, goals, and habits |
| **Layer 2** | `3. Tasks & Weekly Tracker` (DB) | `notion.databases.tasksWeeklyTracker` | **Query on demand** for daily/weekly tasks and execution tracking |
| **Layer 2** | `4. Kendime Notlar` (DB) | `notion.databases.kendimeNotlar` | **Query on demand** for personal notes, ideas, and due reminders (`Status = Aktif`) |
| **Layer 2** | `5. Study Hub` (DB) | `notion.databases.studyHub` | **Query on demand** for courses, slide decks, study progress, and review dates |
| **Layer 3** | `6. Long-Term Archive` (Page) | `notion.pages.longTermArchive` | **On-demand only** — retrieve strictly when the user asks about past history, closed decisions, or completed semesters |

- **Default Startup Load:** For any personal planning, study, decision, or profile task, read `1. Core Identity` and `2. Now (Active Context)` first so responses match the user's tone, preferences, and current life context.
- **Layer 3 Boundary:** Keep `6. Long-Term Archive` out of default context; query it only on explicit historical questions so old context never contaminates present decisions.

## Anti-Staleness Rule (Layer 1 Hygiene)

- Every section inside `2. Now (Active Context)` MUST carry a `Last Reviewed: YYYY-MM-DD` stamp.
- Whenever modifying a section in `2. Now (Active Context)`, update its `Last Reviewed: YYYY-MM-DD` stamp to today's date.
- During weekly reviews or memory checks, flag any item in `2. Now (Active Context)` that is **completed** or **more than 30 days past `Last Reviewed` without verification**. Propose archiving it to the user; once approved, append it to `6. Long-Term Archive` with `Archived: YYYY-MM-DD` and brief context, then remove it from `2. Now (Active Context)`.

## Bilingual Policy

- **English:** System documentation (`AGENTS.md`), Antigravity skills (`SKILL.md` and `references/`), Notion database property keys, JSON config keys, and Google Apps Script code/comments.
- **Turkish:** Personal profile contents (`1. Core Identity`, `2. Now`, `6. Long-Term Archive`), Notion task/note/study entries, `exports/gemini-profile.md`, Telegram briefings, study explanations, discovery interviews, and day-to-day conversation with the user.

## Mandatory Study Calibration Rule

Whenever the user asks to study a presentation, slide deck, PDF, document, or course topic (whether local in `study/`, another local path, or Google Drive):

1. Invoke the [`study-tutor`](.agents/skills/study-tutor/SKILL.md) skill.
2. Ask the **3 clickable `ask_question` pre-study calibration prompts** (Depth, Pacing, Support Style) **before** outputting any summary, outline, or explanation of the material.

## Skill Routing

Load the matching skill whenever the user's request falls into one of these workflows:

| User Intent | Skill | Path |
| :--- | :--- | :--- |
| Study a slide deck, PDF, local file, Google Drive file, or course topic; log study progress | `study-tutor` | [`.agents/skills/study-tutor/SKILL.md`](.agents/skills/study-tutor/SKILL.md) |
| Update `1. Core Identity` or `2. Now`, run the 30-day archival sweep, or run/resume the 5-Module Discovery Interview | `memory-keeper` | [`.agents/skills/memory-keeper/SKILL.md`](.agents/skills/memory-keeper/SKILL.md) |
| Daily check-in, today's plan, Google Calendar / Linear / urgent Gmail check, `Kendime Notlar` triage, weekly planning, or Sunday weekly review | `daily-weekly-planner` | [`.agents/skills/daily-weekly-planner/SKILL.md`](.agents/skills/daily-weekly-planner/SKILL.md) |
| Generate or refresh the compact 1-page Turkish Gemini profile (`exports/gemini-profile.md` + Google Drive `Jarvis-Gemini-Profile`) | `gemini-sync` | [`.agents/skills/gemini-sync/SKILL.md`](.agents/skills/gemini-sync/SKILL.md) |

## Extensibility Convention

Add new life domains (e.g., Finance, Fitness Log, Book Notes) without breaking minimalism:

1. **Notion:** Add a sub-database or view nested cleanly under an appropriate page inside `Jarvis OS`, preserving the exact 6-item top-level root (`1.`–`6.`). Register any new IDs in `config/jarvis-config.json`.
2. **Skills:** Create a new modular folder `.agents/skills/<skill-name>/SKILL.md` (with optional `references/` or `scripts/`) and add one row to the Skill Routing table above.
3. **Heavy Files:** Store large binary files (PDFs, PowerPoints, videos, exported guides) under Google Drive (`googleDrive.jarvisRootFolderId`) or gitignored `study/` — keep Notion pages lean and text-focused.

## Security & Isolation Guardrails

- **Zero Secrets in Repo:** Store `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `NOTION_TOKEN`, `LINEAR_API_KEY`, private `GMAIL_ALERT_SENDERS`, and all API secrets exclusively in Google Apps Script `PropertiesService` (`ScriptProperties`). Keep secrets out of `config/jarvis-config.json`, `AGENTS.md`, skills, `.gs` files, and Git history.
- **Strict Claude Code Isolation:** Keep Notion MCP and all `Jarvis OS` personal context completely isolated from Claude Code (`~/.claude/`, `~/.claude.json`, `.mcp.json`, and software engineering repositories). Software development stays strictly separate from personal memory.
- **Least-Privilege Notion Sharing:** Share only the `Jarvis OS` root page with authorized surfaces (Antigravity Notion MCP, Claude Chat App official Notion connector, and the read-only Google Apps Script integration). Never modify legacy Notion pages outside `Jarvis OS`.
- **Read-Only Cloud Briefing:** The Google Apps Script Notion integration is strictly read-only; due `4. Kendime Notlar` reminders repeat in the 08:00 TRT Telegram briefing until the user triages them interactively in Notion, Antigravity, or Claude Chat.
