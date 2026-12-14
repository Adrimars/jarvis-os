---
name: gemini-sync
description: >-
  Synthesize a compact 1-page Turkish Gemini App profile summary (<=600 words)
  from Notion 1. Core Identity and 2. Now, write it to exports/gemini-profile.md,
  and upload or update Jarvis-Gemini-Profile in place on Google Drive. Use
  whenever Core Identity or Now changes meaningfully or the user asks to sync
  their profile for Gemini App.
---

# Gemini Sync

Generate a tight, token-efficient 1-page Turkish context summary for the Gemini App (Gem attachment or Saved Info) and sync it to Google Drive without creating duplicate files.

## Step 1 — Read Registry & Load Layers 0–1

1. Read [`config/jarvis-config.json`](../../../config/jarvis-config.json) for:
   - `notion.pages.coreIdentity.pageId` (Layer 0)
   - `notion.pages.now.pageId` (Layer 1)
   - `googleDrive.geminiProfileFileName` (default `Jarvis-Gemini-Profile`)
   - `googleDrive.geminiProfileFileId`
   - `googleDrive.geminiProfileUrl`
2. If `coreIdentity.pageId` or `now.pageId` is empty, inform the user that the Notion `Jarvis OS` hub has not been populated yet and stop instead of guessing personal facts.
3. Fetch **`1. Core Identity`** and **`2. Now (Active Context)`** via Notion MCP (`notion-fetch`).
4. Keep Layer 3 (`6. Long-Term Archive`) completely unloaded — historical archive items never belong in the compact Gemini summary.

## Step 2 — Synthesize the 1-Page Turkish Profile (`≤600` Words)

Distill the live Notion content into a single scannable Turkish Markdown document strictly **`≤600` words**, excluding any secrets, tokens, chat IDs, or private credentials. Use this structure:

```markdown
# Jarvis Kişisel Bağlam Özeti (Gemini)

**Son Güncelleme:** YYYY-MM-DD

## İletişim Kuralları
- <ton, doğrudanlık, yanıt yapısı, kaçınılacaklar>

## Kimlik Özeti
- <temel değerler, karar alma çerçevesi, ana yaşam sütunları>

## İlk 3 Aktif Odak
1. <Odak 1>
2. <Odak 2>
3. <Odak 3>
- **Güncel Bağlam:** <aktif dönem, ders/proje özeti>

## Çalışma & Rutin Tercihleri
- **Öğrenme / Anlatım Stili:** <tercih edilen açıklama sırası ve çalışma biçimi>
- **Enerji & Rutin:** <zirve odak saatleri, uyku/sağlık ve haftalık ritim özeti>
```

- If a Notion section still contains `[Pending Discovery]`, mark that bullet briefly as `(Keşif bekleniyor)` rather than inventing details.
- Verify the drafted document stays strictly **at or under 600 words** before writing.

## Step 3 — Write Local Export

Write the finalized Markdown document to [`exports/gemini-profile.md`](../../../exports/gemini-profile.md) (UTF-8, clean overwrite).

## Step 4 — Sync to Google Drive (`gdrive` CLI)

Use the installed `gdrive` skill/CLI to keep a single canonical Drive file named `googleDrive.geminiProfileFileName` (`Jarvis-Gemini-Profile`):

- **Branch A — `googleDrive.geminiProfileFileId` is empty (`""`):**
  1. Search Google Drive for an existing file named `Jarvis-Gemini-Profile` first to avoid duplicates.
  2. If none exists, upload `exports/gemini-profile.md` as a new file named `Jarvis-Gemini-Profile`. If an existing copy is found, confirm or update it in place.
  3. Record the resulting Drive file ID and URL into `config/jarvis-config.json` under `googleDrive.geminiProfileFileId` and `googleDrive.geminiProfileUrl`, preserving all other JSON keys.
- **Branch B — `googleDrive.geminiProfileFileId` is populated:**
  1. Update the existing Google Drive file **in place** by its `geminiProfileFileId` using `exports/gemini-profile.md` so any Gemini Gem attached to that file automatically stays current.
  2. If the Drive ID returns not-found, inform the user before creating a replacement file and updating `config/jarvis-config.json`.

## Step 5 — Report Completion (Turkish)

Reply concisely in Turkish with:
- Word count of `exports/gemini-profile.md` (confirming `≤600` words) and `Son Güncelleme: YYYY-MM-DD`.
- Google Drive sync result (created vs. updated in place) and the `Jarvis-Gemini-Profile` link.
- A quick note that Gemini Gems linked to the Drive file pick up changes automatically, while Gemini **Saved Info** requires pasting the updated snippet if used.

## Completion Criteria

A `gemini-sync` run is complete only when:
- Only `1. Core Identity` and `2. Now (Active Context)` were read (never Layer 3).
- `exports/gemini-profile.md` was written in Turkish, contains all 4 profile sections plus `Son Güncelleme: YYYY-MM-DD`, stays `≤600` words, and contains zero secrets.
- `Jarvis-Gemini-Profile` was uploaded or updated in place on Google Drive via `gdrive`, and `config/jarvis-config.json` holds the live `geminiProfileFileId` and `geminiProfileUrl`.
