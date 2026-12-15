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
  - Runs on Google Apps Script (`Europe/Istanbul`, zero server cost) using a strictly **read-only** Notion integration, primary Google Calendar, and Telegram Bot API.
  - Daily `08:00` morning briefing (Calendar + today/overdue tasks + open weekly goals + due `Kendime Notlar` reminders) and Sunday `20:00` AI-driven weekly closure reminder.
  - Independent `try/catch` fault isolation per source and secret redaction on errors.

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

## Security & Privacy Model

- **Zero Secrets in Git:** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, and `NOTION_TOKEN` live exclusively in Google Apps Script `PropertiesService`.
- **Personal Context Stays Local / Private:** `config/jarvis-config.json`, `exports/gemini-profile.md`, `.env`, and heavy study binaries are gitignored.
- **Claude Code Isolation:** Software engineering tools remain completely decoupled from personal Notion memory.
