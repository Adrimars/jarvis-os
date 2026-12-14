---
name: memory-keeper
description: >-
  Manage Jarvis OS 4-layer Notion memory: update 1. Core Identity or 2. Now
  (Active Context), enforce Last Reviewed dates, run the 30-day anti-staleness
  archival sweep into 6. Long-Term Archive, or run and resume the 5-Module Deep
  Discovery Interview. Use whenever personal profile facts change, memory
  hygiene is needed, or discovery onboarding starts/resumes.
---

# Memory Keeper

Maintain clean, living, non-stale personal memory across Notion's 4-layer `Jarvis OS` architecture.

## Setup — Read Registry First

Before any Notion call, read [`config/jarvis-config.json`](../../../config/jarvis-config.json) for:
- `notion.pages.coreIdentity.pageId` (Layer 0)
- `notion.pages.now.pageId` (Layer 1)
- `notion.pages.longTermArchive.pageId` (Layer 3)

If these IDs are empty, inform the user that the Notion `Jarvis OS` hub has not been created yet and stop before making Notion writes.

Keep all personal content written to Notion in **Turkish** and concise ("az ve öz"). Keep `6. Long-Term Archive` unloaded unless archiving approved items or answering an explicit historical question.

---

## Workflow 1 — Update `1. Core Identity` (Layer 0)

Use when core preferences, values, communication rules, learning style, or baseline health/routine principles evolve.

1. Fetch `1. Core Identity` via `notion-fetch`.
2. Identify which of the 5 numbered sections changes:
   - `1. Communication & Response Constitution`
   - `2. Character, Values & Decision-Making Framework`
   - `3. Long-Term Vision & Core Life Pillars`
   - `4. Learning & Academic Style`
   - `5. Baseline Routines, Energy & Health Principles`
3. Draft the exact revised Turkish lines and present them to the user for **explicit confirmation** — never overwrite Layer 0 silently.
4. After approval, apply the targeted edit via `notion-update-page`.
5. If communication rules, core identity, or study/routine preferences changed meaningfully, offer to invoke `gemini-sync` so `exports/gemini-profile.md` and Google Drive stay current.

---

## Workflow 2 — Update `2. Now (Active Context)` (Layer 1)

Use when current focuses, courses, monthly/weekly goals, active habits, or recent key updates change.

1. Fetch `2. Now (Active Context)` via `notion-fetch`.
2. Update the relevant section(s) cleanly in Turkish via `notion-update-page`.
3. **Mandatory stamp:** Set `Last Reviewed: YYYY-MM-DD` (today's date) on every modified section.
4. If the edit marks an existing item as finished or superseded, move it to `6. Long-Term Archive` (Workflow 3) rather than leaving completed clutter in `Now`.
5. If top 3 focuses or major active context changed, offer or invoke `gemini-sync`.

---

## Workflow 3 — Anti-Staleness Archival Sweep (30-Day Rule)

Use during weekly reviews or whenever auditing `2. Now (Active Context)` for freshness.

1. Fetch `2. Now (Active Context)` via `notion-fetch`.
2. Inspect every section's `Last Reviewed: YYYY-MM-DD` date and every bullet item against today's date:
   - Flag **completed or expired** items (done goals, finished courses, past events).
   - Flag **stale** sections or items whose `Last Reviewed` date is **more than 30 days old** without verification.
3. Present a clear Turkish review list to the user proposing for each flagged item:
   - **Arşivle** → move to `6. Long-Term Archive`
   - **Güncel Tut** → keep in `Now` and refresh `Last Reviewed: YYYY-MM-DD`
   - **Güncelle** → edit wording before keeping
4. Wait for the user's confirmation before deleting anything from `Now`.
5. For every item approved for archival:
   - Append an entry to `6. Long-Term Archive` via `notion-update-page` using this format:
     `- **[Item / Topic]** (Archived: YYYY-MM-DD | Source: <Now section>) — <1–2 line Turkish outcome or context>`
   - Delete the archived item from `2. Now (Active Context)`.
6. Stamp `Last Reviewed: YYYY-MM-DD` (today) on every verified section remaining in `2. Now (Active Context)`.
7. If Top 3 Active Focuses changed during the sweep, run `gemini-sync`.

---

## Workflow 4 — Run or Resume the 5-Module Deep Discovery Interview

Use when running initial profile onboarding or resuming remaining discovery modules.

1. Read [`references/discovery-modules.md`](references/discovery-modules.md) for all 5 module prompts, synthesis templates, and exact target sections.
2. Fetch `1. Core Identity` (and `2. Now (Active Context)`) via `notion-fetch`.
3. Check which of the 5 numbered sections in `1. Core Identity` still contain `[Pending Discovery]`:
   - Report progress cleanly in Turkish (completed modules vs. remaining modules).
   - Resume from the first `[Pending Discovery]` module unless the user asks for a specific module.
4. Run **one module at a time** in conversational Turkish (ask 1–3 focused questions per turn; probe gently on vague answers until actionable preferences emerge).
5. At the end of each module:
   - Present a crisp Turkish synthesis matching the module's template in `references/discovery-modules.md`.
   - Ask the user to confirm or tweak the synthesis.
   - Write the approved content to the target section of `1. Core Identity` (removing `[Pending Discovery]`) and any active-horizon items into `2. Now (Active Context)` stamped with `Last Reviewed: YYYY-MM-DD`.
6. Ask whether to continue to the next module now or pause and resume in a later session.
7. Once all 5 modules are populated (zero `[Pending Discovery]` markers remaining), invoke `gemini-sync` to generate and sync `exports/gemini-profile.md` and `Jarvis-Gemini-Profile` on Google Drive.

---

## Completion Criteria

A `memory-keeper` run is complete only when:
- Every Layer 0 edit and every Layer 1 → Layer 3 archival deletion received explicit user confirmation before writing.
- Every modified or verified section in `2. Now (Active Context)` carries an updated `Last Reviewed: YYYY-MM-DD` stamp.
- Every archived entry in `6. Long-Term Archive` includes `Archived: YYYY-MM-DD` and brief context, and is removed from `Now`.
- Any completed discovery module replaced its `[Pending Discovery]` placeholder and checked whether `gemini-sync` needs a refresh.
