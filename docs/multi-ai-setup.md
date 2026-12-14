# Multi-AI Setup & Isolation Audit Guide

This runbook configures external AI surfaces for **Jarvis OS** while preserving strict boundaries:

- **Antigravity (PC):** Full Read/Write command center (`AGENTS.md` + Notion MCP + Google Workspace CLIs).
- **Claude Chat App (Web / Desktop / Mobile):** Live Read/Write via the official Notion connector, scoped **strictly** to the `Jarvis OS` root page.
- **Gemini App (Web / Mobile):** Lightweight 1-page Turkish context summary (`Jarvis-Gemini-Profile` on Google Drive / `exports/gemini-profile.md`) plus native Google Calendar/Drive access — no live Notion sync.
- **Claude Code:** **Strictly isolated** — zero Notion MCP servers and zero `Jarvis OS` workspace references.

> **Registry Reference:** Always check [`config/jarvis-config.json`](../config/jarvis-config.json) for live Notion page/database IDs and the canonical Google Drive `geminiProfileFileId` / `geminiProfileUrl`. Never store API keys, tokens, or chat IDs in this repository.

---

## 1. Claude Chat App — Scoped Notion Connector

Connect Claude Chat App (Web, Desktop, or Mobile) to `Jarvis OS` without exposing legacy Notion pages.

### Setup Checklist

1. Open **Claude** → **Settings** → **Connectors** (or **Integrations**).
2. Locate the official **Notion** connector and click **Connect**.
3. On Notion's OAuth consent screen, click **Select pages**.
4. **Uncheck** all legacy/personal pages and select **only** the `Jarvis OS` root page (`notion.rootPageId` / `notion.rootPageUrl` in `config/jarvis-config.json`).
   - Selecting `Jarvis OS` automatically grants access to its 6 child items (`1. Core Identity` through `6. Long-Term Archive`) while keeping all legacy Notion pages invisible.
5. Approve the connection and return to Claude.
6. *(Optional — Recommended)* Add a short note in Claude **Profile Preferences** or a dedicated **Jarvis Project** instruction so Claude follows the same 4-layer memory contract as [`AGENTS.md`](../AGENTS.md):
   - Always read `1. Core Identity` and `2. Now (Active Context)` before personal advice or planning.
   - Query `3. Tasks & Weekly Tracker`, `4. Kendime Notlar`, and `5. Study Hub` only on demand.
   - Never pre-load `6. Long-Term Archive` unless explicitly asked about past history.
   - Communicate and write personal Notion entries in Turkish; always update `Last Reviewed: YYYY-MM-DD` when modifying `2. Now (Active Context)`.

### Verification Checklist

- [ ] Ask Claude Chat: *"Notion'daki `Jarvis OS` altındaki `1. Core Identity` ve `2. Now (Active Context)` sayfalarını okuyup kısaca özetle."* — confirm both pages read cleanly.
- [ ] Ask Claude Chat to search Notion for a known legacy page title outside `Jarvis OS` — confirm it returns **no results** (strict scope verified).
- [ ] Confirm `Jarvis OS` still has strictly 6 child items (`1.`–`6.`).

---

## 2. Claude Code — Strict Isolation Audit

Per PRD NG1 / §6.1 and [`AGENTS.md`](../AGENTS.md), **Claude Code** is reserved strictly for software engineering and must never connect to Notion MCP or reference `Jarvis OS`.

> **Critical Gotcha (`claude.ai` Connector Inheritance):** By default, Claude Code automatically inherits remote connectors enabled on the same `claude.ai` account (such as `claude.ai Notion` from Section 1). To keep Claude Code strictly isolated once Claude Chat App is connected to Notion, disable `claude.ai` MCP inheritance in `~/.claude/settings.json`:
>
> ```json
> {
>   "env": {
>     "ENABLE_CLAUDEAI_MCP_SERVERS": "false"
>   }
> }
> ```
>
> *(Alternatively, pass `ENABLE_CLAUDEAI_MCP_SERVERS=false` per shell session, or explicitly disable `claude.ai Notion` inside Claude Code's `/mcp` menu if you want other `claude.ai` connectors enabled.)*

### Files to Audit

| Path | What Must Be Checked / Absent |
| :--- | :--- |
| `~/.claude/settings.json` | No local Notion MCP server or `Jarvis OS` path; `"env": { "ENABLE_CLAUDEAI_MCP_SERVERS": "false" }` set to block `claude.ai Notion` inheritance |
| `~/.claude.json` | No `mcpServers` entry pointing to Notion, no `Jarvis OS` workspace project entry, and check `claudeAiMcpEverConnected` for inherited `claude.ai Notion` |
| `~/.claude/` (`agents/`, `commands/`, `skills/`, `CLAUDE.md`, `settings.local.json`, `mcp.json`) | No instruction or MCP config loading `Jarvis OS` or personal Notion IDs |
| `.mcp.json` (in this workspace or active software repos) | Must not exist with Notion MCP in coding repos or this workspace |

### Read-Only PowerShell Audit Command

Run from PowerShell (read-only; makes no changes):

```powershell
$targets = @(
  "$env:USERPROFILE\.claude.json",
  "$env:USERPROFILE\.claude\settings.json",
  "$env:USERPROFILE\.claude\settings.local.json",
  "$env:USERPROFILE\.claude\CLAUDE.md",
  "$env:USERPROFILE\.claude\mcp.json",
  ".\.mcp.json"
)

foreach ($dir in @("$env:USERPROFILE\.claude\agents", "$env:USERPROFILE\.claude\commands", "$env:USERPROFILE\.claude\skills")) {
  if (Test-Path $dir) {
    $targets += Get-ChildItem -Path $dir -File -Recurse | Select-Object -ExpandProperty FullName
  }
}

foreach ($path in $targets) {
  if (Test-Path $path) {
    try {
      $hits = Select-String -Path $path -Pattern 'notion|jarvis' -CaseSensitive:$false -ErrorAction Stop
      if ($hits) {
        Write-Host "[WARN/FAIL] Match found in $path" -ForegroundColor Red
        $hits | ForEach-Object { Write-Host "  Line $($_.LineNumber): $($_.Line.Trim())" }
      } else {
        Write-Host "[PASS] Clean: $path" -ForegroundColor Green
      }
    } catch {
      Write-Host "[ERROR] Cannot read $path : $($_.Exception.Message)" -ForegroundColor Yellow
    }
  } else {
    Write-Host "[PASS] Not present: $path" -ForegroundColor DarkGray
  }
}

$settingsPath = "$env:USERPROFILE\.claude\settings.json"
if (Test-Path $settingsPath) {
  try {
    $settings = Get-Content -Raw $settingsPath -ErrorAction Stop | ConvertFrom-Json
    $disabled = ($null -ne $settings.env) -and ($settings.env.ENABLE_CLAUDEAI_MCP_SERVERS -eq 'false')
    if ($disabled) {
      Write-Host "[PASS] claude.ai MCP inheritance disabled (ENABLE_CLAUDEAI_MCP_SERVERS=false)" -ForegroundColor Green
    } else {
      Write-Host "[WARN] ENABLE_CLAUDEAI_MCP_SERVERS is not set to 'false' in $settingsPath (Claude Code may inherit claude.ai Notion)" -ForegroundColor Yellow
    }
  } catch {
    Write-Host "[ERROR] Cannot parse $settingsPath : $($_.Exception.Message)" -ForegroundColor Yellow
  }
}
```

### Pass Criteria & Remediation

- [ ] Every checked file reports `[PASS] Clean` or `[PASS] Not present` (no `Jarvis OS` workspace path, no personal Notion IDs, and no local Notion `mcpServers`).
- [ ] `~/.claude/settings.json` sets `"ENABLE_CLAUDEAI_MCP_SERVERS": "false"` (or `claude.ai Notion` is explicitly disabled in Claude Code `/mcp`), preventing `claude.ai` connector leakage from Claude Chat App.
- [ ] `claude mcp list` shows no active Notion MCP server.
- **If a match appears:** Remove the offending MCP entry or `Jarvis OS` reference from the Claude Code config immediately, and set `ENABLE_CLAUDEAI_MCP_SERVERS=false` in `~/.claude/settings.json` so personal Notion memory stays isolated from coding sessions.

---

## 3. Gemini App — Profile Summary Bridge (`Jarvis-Gemini-Profile`)

Gemini App consumes a compact, token-efficient 1-page Turkish summary (`≤600` words, generated exclusively from Layers 0–1) stored locally at [`exports/gemini-profile.md`](../exports/gemini-profile.md) and synced in place to Google Drive as **`Jarvis-Gemini-Profile`** (`googleDrive.geminiProfileFileId` / `googleDrive.geminiProfileUrl` in [`config/jarvis-config.json`](../config/jarvis-config.json)).

Choose **Option A (Recommended — Gemini Gem)** or **Option B (Gemini Saved Info)** — or use both.

### Option A (Recommended): Dedicated Gemini Gem Linked to Google Drive

1. Open **Gemini** (Web) → **Gem manager** → **New Gem**.
2. Name the Gem `Jarvis` (or `Kişisel Asistan`).
3. Add concise instructions in Turkish, e.g.:
   > *Sen kullanıcının kişisel asistanısın. Ekli `Jarvis-Gemini-Profile` dosyasındaki iletişim kurallarına, kimlik özetine, ilk 3 aktif odağa ve çalışma/rutin tercihlerine göre yanıt ver. Yanıtları net, öz ve Türkçe üret. Dosyada `(Keşif bekleniyor)` yazan alanları uydurma.*
4. Under **Knowledge** (Files), click **Add from Google Drive** and attach **`Jarvis-Gemini-Profile`** (verify it matches `googleDrive.geminiProfileUrl` in `config/jarvis-config.json`).
5. Save the Gem.

### Option B: Gemini Saved Info (Quick Fallback / Global Context)

1. Open [`exports/gemini-profile.md`](../exports/gemini-profile.md) locally (or open `Jarvis-Gemini-Profile` on Google Drive).
2. Open **Gemini** → **Settings** → **Saved Info** (or **Instructions for Gemini**).
3. Add concise bullets from the summary (Communication Rules, Core Identity Snapshot, Top 3 Active Focuses, Study & Routine Preferences) and save.

### How to Refresh After `gemini-sync` Runs

Whenever `1. Core Identity` or `2. Now (Active Context)` changes meaningfully (e.g., after Phase 5 Deep Discovery or a weekly review):

1. In Antigravity, trigger the [`gemini-sync`](../.agents/skills/gemini-sync/SKILL.md) skill (e.g., *"Gemini profilimi senkronize et"*).
2. `gemini-sync` regenerates `exports/gemini-profile.md` (`≤600` words, Layers 0–1 only, fresh `Son Güncelleme: YYYY-MM-DD`) and updates the **existing** `Jarvis-Gemini-Profile` file **in place** on Google Drive using `googleDrive.geminiProfileFileId` (zero duplicate Drive files).
3. **If using a Gemini Gem (Option A):** Because the Drive file ID stays unchanged, the attached file remains canonical; re-attach only if Gemini caches an older snapshot.
4. **If using Saved Info (Option B):** Replace the outdated bullets in Gemini **Saved Info** with the updated content of `exports/gemini-profile.md`.

### Verification Checklist

- [ ] `config/jarvis-config.json` contains non-empty `googleDrive.geminiProfileFileId` and `googleDrive.geminiProfileUrl`.
- [ ] `exports/gemini-profile.md` is in Turkish, `≤600` words, and contains zero secrets.
- [ ] Ask Gemini (in the Jarvis Gem or with Saved Info active): *"İletişim tercihlerimi ve güncel odak alanlarımı özetle."* — confirm it accurately reflects `Jarvis-Gemini-Profile` without fabricating pending sections.
