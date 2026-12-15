# Jarvis OS — Personal Context OS & Second Brain

A minimalist, zero-cost **Personal Context Operating System** built around a 4-layer Notion memory hub, modular AI agent skills (`AGENTS.md` + `.agents/skills/`), and a 24/7 PC-independent Telegram morning briefing powered by Google Apps Script.

## Architecture

- **Notion (`Jarvis OS` — 6-Item Minimal Root):**
  - **Layer 0 — `1. Core Identity`** *(Always Loaded)*: Communication rules, values, decision framework, learning style, and baseline routines.
  - **Layer 1 — `2. Now (Active Context)`** *(Always Loaded, Weekly Verified)*: Active semester/courses, goals, top 3 focuses, and habits stamped with `Last Reviewed: YYYY-MM-DD` (30-day anti-staleness rule).
  - **Layer 2 — Operational Databases** *(On-Demand)*: `3. Tasks & Weekly Tracker`, `4. Kendime Notlar` (quick notes & reminders), and `5. Study Hub`.
  - **Layer 3 — `6. Long-Term Archive`** *(On-Demand Only)*: Permanent vault for past decisions and completed context — excluded from default loading.
- **Modular Agent Skills (`.agents/skills/`):**
  - [`study-tutor`](.agents/skills/study-tutor/SKILL.md): Mandatory 3-question pre-study calibration before example-driven vertical step-by-step teaching and `5. Study Hub` tracking.
  - [`memory-keeper`](.agents/skills/memory-keeper/SKILL.md): 4-layer Notion updates, 30-day archival sweep, and 5-Module Deep Discovery Interview.
  - [`daily-weekly-planner`](.agents/skills/daily-weekly-planner/SKILL.md): Daily check-in, Google Calendar alignment, `Kendime Notlar` triage, and agent-driven weekly closure.
  - [`gemini-sync`](.agents/skills/gemini-sync/SKILL.md): Synthesizes a compact 1-page profile (`<=600` words) to `exports/gemini-profile.md` and syncs in place to Google Drive (`Jarvis-Gemini-Profile`).
- **Google Drive Shared Hub (`googleDrive.jarvisRootFolderId`):**
  - Centralized cloud root (`Jarvis/`) indexing `Study/` course folders (`courseFolders`) and non-study domain folders (`domainFolders`, e.g., `Travel`, `Personal`, `Inbox`) in `config/jarvis-config.json` for zero-URL auto-discovery across workflows.
- **24/7 Cloud Morning Briefing (`cloud/morning-briefing/`):**
  - Runs on Google Apps Script (`Europe/Istanbul`, zero server cost) using strictly **read-only** Notion, Google Calendar, Gmail (`gmail.readonly`), optional Linear GraphQL, public RSS/Atom feeds, and Telegram Bot API.
  - **Daily `08:00` Morning Briefing:** Primary Google Calendar + today/overdue Notion tasks + open weekly goals (7-day horizon, deduplicated) + optional Linear due/overdue assigned issues + unread urgent Gmail summary + due `Kendime Notlar` reminders.
  - **15-Minute Urgent Gmail Alerts:** Instant Telegram notifications for VIP senders, bilingual Turkish/English urgent keywords, and starred unread threads (with VIP/starred `List-Unsubscribe` bypass, commit-after-send deduplication, and `LockService` guard).
  - **Saturday `10:00` Weekend News Digest:** Zero-cost 5-category RSS/Atom digest (`Teknoloji & AI`, `Ekonomi`, `Türkiye Gündemi`, `Dünya Siyaseti`, `Bilim`) with concurrent `UrlFetchApp.fetchAll`, round-robin source diversity, and Jaccard deduplication.
  - **Sunday `20:00` Weekly Closure Prompt:** Triggers the Antigravity agent-driven weekly review.
  - Independent `try/catch` fault isolation per source, HTML-safe chunking, and strict secret redaction on errors.

## Repository Layout

```text
├── AGENTS.md                         # Root agent operating contract & 4-layer rules
├── config/
│   └── jarvis-config.example.json    # Copy to config/jarvis-config.json (gitignored)
├── .agents/skills/                   # Modular agent skills
│   ├── study-tutor/
│   ├── memory-keeper/
│   ├── daily-weekly-planner/
│   └── gemini-sync/
├── cloud/morning-briefing/           # Google Apps Script modules + SETUP.md
├── tests/morning-briefing/           # Node.js VM unit test suite (`node --test`)
├── .github/workflows/test.yml        # GitHub Actions CI for GAS unit tests
├── docs/multi-ai-setup.md            # Claude Chat, Claude Code isolation & Gemini guide
├── exports/.gitkeep                  # Generated exports/gemini-profile.md (gitignored)
└── study/.gitkeep                    # Drop-in study materials (binary decks gitignored)
```

## Quick Start

1. **Create your local config registry (gitignored):**
   ```bash
   cp config/jarvis-config.example.json config/jarvis-config.json
   ```
   Create your 6-item `Jarvis OS` hub in Notion and a `Jarvis` root folder (with `Study` and shared domain subfolders) in Google Drive, then populate your page/database/data-source and Drive IDs in `config/jarvis-config.json`.
2. **Deploy the 24/7 Telegram Morning Briefing:**
   Follow [`cloud/morning-briefing/SETUP.md`](cloud/morning-briefing/SETUP.md) to configure your Telegram Bot, read-only Notion integration, and Google Apps Script `ScriptProperties` (no secrets ever enter this repository).
3. **Connect Multi-AI Surfaces Safely:**
   Follow [`docs/multi-ai-setup.md`](docs/multi-ai-setup.md) to connect Claude Chat App, attach `Jarvis-Gemini-Profile` to Gemini App, and audit strict Claude Code isolation (`ENABLE_CLAUDEAI_MCP_SERVERS=false`).

4. **Run Local Cloud Unit Tests (Optional):**
   ```bash
   node --test tests/morning-briefing/*.test.mjs
   ```

## Security & Privacy Model

- **Zero Secrets in Git:** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `NOTION_TOKEN`, `LINEAR_API_KEY`, and private `GMAIL_ALERT_SENDERS` rules live exclusively in Google Apps Script `PropertiesService`.
- **Personal Context Stays Local / Private:** `config/jarvis-config.json`, `exports/gemini-profile.md`, `.clasp.json`, `.env`, and heavy study binaries are gitignored.
- **Claude Code Isolation:** Software engineering tools remain completely decoupled from personal Notion memory.
