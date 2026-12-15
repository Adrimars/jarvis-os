import test from "node:test";
import assert from "node:assert/strict";
import { createGasContext } from "./_helpers.mjs";

function makeNotionTaskPage({
  id,
  title,
  status = "Yapılacak",
  scope = "Günlük",
  priority = "Orta",
  area = "Ders",
  dueDate = "",
  notes = "",
}) {
  return {
    id,
    properties: {
      Task: { title: title ? [{ plain_text: title }] : [] },
      Status: { select: status ? { name: status } : null },
      Scope: { select: scope ? { name: scope } : null },
      Priority: { select: priority ? { name: priority } : null },
      Area: { select: area ? { name: area } : null },
      "Due Date": { date: dueDate ? { start: dueDate } : null },
      Notes: { rich_text: notes ? [{ plain_text: notes }] : [] },
    },
  };
}

function makeNotionNotePage({
  id,
  title,
  type = "Hatırlatma",
  status = "Aktif",
  remindDate = "",
}) {
  return {
    id,
    properties: {
      Note: { title: title ? [{ plain_text: title }] : [] },
      Type: { select: type ? { name: type } : null },
      Status: { select: status ? { name: status } : null },
      "Remind Date": { date: remindDate ? { start: remindDate } : null },
    },
  };
}

test("Config.gs validates missing properties, parses booleans/Turkish folding, and formats TRT dates", () => {
  const { context: missingCtx } = createGasContext({
    omitDefaultProperties: true,
    properties: { TELEGRAM_BOT_TOKEN: "tok" },
  });
  assert.throws(
    () => missingCtx.loadConfig(),
    /Missing required Script Properties: TELEGRAM_CHAT_ID, NOTION_TOKEN, NOTION_TASKS_DB_ID, NOTION_NOTES_DB_ID/
  );

  const { context } = createGasContext();
  assert.equal(context.parseBoolean_("true", false), true);
  assert.equal(context.parseBoolean_("0", true), false);
  assert.equal(context.parseBoolean_("off", true), false);
  assert.equal(context.parseBoolean_("   ", true), true);
  assert.equal(context.foldTurkishAscii_("VİZE MÜLAKAT SINAV ÖDEV ÇAĞRI"), "vize mulakat sinav odev cagri");
  assert.equal(context.addDaysToIsoDate("2026-12-31", 1), "2027-01-01");
  assert.equal(context.addDaysToIsoDate("2026-03-01", -1), "2026-02-28");
  assert.throws(() => context.addDaysToIsoDate("bad-date", 1), /Invalid ISO date/);
  assert.equal(context.getTrtOffsetString_(new Date("2026-12-15T08:00:00+03:00")), "+03:00");
  assert.equal(
    context.getDayOfWeekTrt(new Date("2026-12-15T08:00:00+03:00")),
    2
  );
  assert.equal(
    context.formatTurkishDate(new Date("2026-12-15T08:00:00+03:00")),
    "Salı, 15 Aralık 2026"
  );
});

test("NotionClient.gs paginates, sorts priority/overdue tasks, enforces 7-day weekly horizon, and filters due notes", () => {
  const { context, fetchCalls } = createGasContext({
    fetchHandler(url, options) {
      const payload = JSON.parse(options.payload);
      if (url.includes("/databases/tasks-db-id/query")) {
        if (!payload.start_cursor) {
          return {
            status: 200,
            body: {
              results: [
                makeNotionTaskPage({
                  id: "t-due-today",
                  title: "CS101 HW3",
                  scope: "Günlük",
                  priority: "Yüksek",
                  dueDate: "2026-12-15",
                }),
                makeNotionTaskPage({
                  id: "t-overdue-weekly",
                  title: "Sample sprint goal",
                  scope: "Haftalık",
                  priority: "Orta",
                  dueDate: "2026-12-13",
                }),
                makeNotionTaskPage({
                  id: "t-done",
                  title: "Already done",
                  status: "Tamamlandı",
                  dueDate: "2026-12-14",
                }),
              ],
              has_more: true,
              next_cursor: "page-2",
            },
          };
        }
        return {
          status: 200,
          body: {
            results: [
              makeNotionTaskPage({
                id: "t-weekly-near",
                title: "Staj başvuruları",
                scope: "Haftalık",
                priority: "Yüksek",
                dueDate: "2026-12-20",
              }),
              makeNotionTaskPage({
                id: "t-weekly-far",
                title: "Ocak final hazırlığı",
                scope: "Haftalık",
                priority: "Yüksek",
                dueDate: "2027-01-07",
              }),
              makeNotionTaskPage({
                id: "t-weekly-nodate",
                title: "CV güncelle",
                scope: "Haftalık",
                priority: "Düşük",
              }),
            ],
            has_more: false,
          },
        };
      }

      if (url.includes("/databases/notes-db-id/query")) {
        return {
          status: 200,
          body: {
            results: [
              makeNotionNotePage({
                id: "n-2",
                title: "Kütüphane kitap iadesi",
                remindDate: "2026-12-15",
              }),
              makeNotionNotePage({
                id: "n-1",
                title: "Eski hatırlatma",
                remindDate: "2026-12-10",
              }),
              makeNotionNotePage({
                id: "n-future",
                title: "Gelecek not",
                remindDate: "2026-12-20",
              }),
              makeNotionNotePage({
                id: "n-archived",
                title: "Arşivli not",
                status: "Arşiv",
                remindDate: "2026-12-10",
              }),
            ],
            has_more: false,
          },
        };
      }

      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const config = context.loadConfig();
  const summary = context.fetchTasksSummary(config, "2026-12-15");

  assert.equal(fetchCalls.length, 2);
  assert.deepEqual(
    Array.from(summary.priorityTasks).map((t) => t.id),
    ["t-overdue-weekly", "t-due-today"]
  );
  // Far-future weekly task (2027-01-07) excluded from 7-day rolling horizon.
  assert.deepEqual(
    Array.from(summary.weeklyOpen).map((t) => t.id),
    ["t-overdue-weekly", "t-weekly-near", "t-weekly-nodate"]
  );

  // Formatter deduplicates t-overdue-weekly so it doesn't appear twice in Telegram.
  const briefingHtml = context.formatMorningBriefing({
    dateLabel: "Salı, 15 Aralık 2026",
    todayIso: "2026-12-15",
    events: [],
    tasksSummary: summary,
    dueNotes: [],
  });
  const occurrences = briefingHtml.split("Sample sprint goal").length - 1;
  assert.equal(occurrences, 1);
  assert.equal(briefingHtml.includes("Staj başvuruları"), true);
  assert.equal(briefingHtml.includes("CV güncelle"), true);

  const notes = Array.from(context.fetchDueNotes(config, "2026-12-15"));
  assert.deepEqual(
    notes.map((n) => n.id),
    ["n-1", "n-2"]
  );
  assert.equal(notes[0].isOverdue, true);
  assert.equal(notes[1].isOverdue, false);
});

test("CalendarClient.gs skips declined and previous-day midnight spillover events and sorts all-day before timed", () => {
  const calendarEvents = [
    {
      getMyStatus: () => "NO",
      isAllDayEvent: () => false,
      getTitle: () => "Declined sync",
      getLocation: () => "",
      getStartTime: () => new Date("2026-12-15T10:00:00+03:00"),
      getEndTime: () => new Date("2026-12-15T11:00:00+03:00"),
    },
    {
      getMyStatus: () => "OWNER",
      isAllDayEvent: () => false,
      getTitle: () => "Yesterday late night",
      getLocation: () => "",
      getStartTime: () => new Date("2026-12-14T22:00:00+03:00"),
      getEndTime: () => new Date("2026-12-15T00:00:00+03:00"),
    },
    {
      getMyStatus: () => "OWNER",
      isAllDayEvent: () => false,
      getTitle: () => "CS201 Lab",
      getLocation: () => "Lab B",
      getStartTime: () => new Date("2026-12-15T14:00:00+03:00"),
      getEndTime: () => new Date("2026-12-15T16:00:00+03:00"),
    },
    {
      getMyStatus: () => "OWNER",
      isAllDayEvent: () => true,
      getTitle: () => "Staj son gün",
      getLocation: () => "",
    },
    {
      getMyStatus: () => "YES",
      isAllDayEvent: () => false,
      getTitle: () => "Sabah toplantısı",
      getLocation: () => "Online",
      getStartTime: () => new Date("2026-12-15T09:30:00+03:00"),
      getEndTime: () => new Date("2026-12-15T10:00:00+03:00"),
    },
  ];

  const { context } = createGasContext({ calendarEvents });
  const events = Array.from(
    context.fetchTodayCalendarEvents(new Date("2026-12-15T08:00:00+03:00"))
  );

  assert.deepEqual(
    events.map((e) => e.title),
    ["Staj son gün", "Sabah toplantısı", "CS201 Lab"]
  );
  assert.equal(events[0].isAllDay, true);
  assert.equal(events[1].startTime, "09:30");
  assert.equal(events[1].endTime, "10:00");
});

test("TelegramClient.gs balances open HTML tags across oversized single-line chunks and redacts bot token on network exceptions", () => {
  const { context } = createGasContext({
    properties: { TELEGRAM_BOT_TOKEN: "999999:SUPER_SECRET_BOT_TOKEN" },
    fetchHandler(url) {
      throw new Error(`DNS error: ${url}`);
    },
  });

  const longLinkLine =
    '• <a href="https://example.com/article"><b>' +
    Array.from({ length: 20 }, (_, i) => `word${i}`).join(" ") +
    "</b></a>";

  const chunks = Array.from(context.chunkTelegramMessage(longLinkLine, 85));
  assert.equal(chunks.length > 1, true);
  for (const chunk of chunks) {
    assert.equal(chunk.length <= 85, true);
    assert.equal((chunk.match(/<a /g) || []).length, (chunk.match(/<\/a>/g) || []).length);
    assert.equal((chunk.match(/<b>/g) || []).length, (chunk.match(/<\/b>/g) || []).length);
  }

  // Network exception from UrlFetchApp.fetch must never leak the Telegram bot token.
  let caughtErr = null;
  try {
    context.sendTelegramMessage(context.loadConfig(), "<b>Test</b>");
  } catch (err) {
    caughtErr = err;
  }
  assert.ok(caughtErr);
  assert.equal(caughtErr.message.includes("SUPER_SECRET_BOT_TOKEN"), false);
  assert.equal(caughtErr.message.includes("/bot[REDACTED]"), true);
});

test("Main.gs setupTriggers handles enabled vs disabled Gmail triggers and redacts Telegram token on delivery failure", () => {
  const existingTriggers = [
    { getHandlerFunction: () => "sendMorningBriefing" },
    { getHandlerFunction: () => "sendWeeklyReviewPrompt" },
    { getHandlerFunction: () => "checkUrgentEmails" },
    { getHandlerFunction: () => "sendWeekendNewsDigest" },
    { getHandlerFunction: () => "unrelatedOtherHandler" },
  ];

  const { context: enabledCtx, createdTriggers, deletedTriggers } = createGasContext({
    properties: { GMAIL_ALERT_INTERVAL_MINUTES: "10" },
    existingTriggers,
  });

  const summary = enabledCtx.setupTriggers();
  assert.equal(summary.deleted, 4);
  assert.equal(summary.created, 4);
  assert.equal(summary.gmailEnabled, true);
  assert.equal(summary.gmailIntervalMinutes, 10);
  assert.equal(deletedTriggers.length, 4);
  assert.equal(createdTriggers.length, 4);

  const gmailTrigger = createdTriggers.find(
    (t) => t.handlerFunction === "checkUrgentEmails"
  );
  assert.equal(gmailTrigger.everyMinutes, 10);
  const weekendTrigger = createdTriggers.find(
    (t) => t.handlerFunction === "sendWeekendNewsDigest"
  );
  assert.equal(weekendTrigger.onWeekDay, "SATURDAY");
  assert.equal(weekendTrigger.atHour, 10);
  assert.equal(weekendTrigger.inTimezone, "Europe/Istanbul");

  // When GMAIL_ALERT_ENABLED=false, old Gmail trigger is deleted and only 3 triggers are created.
  const {
    context: disabledCtx,
    createdTriggers: disabledCreated,
    deletedTriggers: disabledDeleted,
  } = createGasContext({
    properties: { GMAIL_ALERT_ENABLED: "false" },
    existingTriggers,
  });

  const disabledSummary = disabledCtx.setupTriggers();
  assert.equal(disabledSummary.deleted, 4);
  assert.equal(disabledSummary.created, 3);
  assert.equal(disabledSummary.gmailEnabled, false);
  assert.equal(disabledDeleted.length, 4);
  assert.equal(disabledCreated.length, 3);
  assert.equal(
    disabledCreated.some((t) => t.handlerFunction === "checkUrgentEmails"),
    false
  );

  // Delivery failure in sendWeeklyReviewPrompt never leaks bot token to logs or thrown error.
  const { context: failCtx, logs } = createGasContext({
    properties: { TELEGRAM_BOT_TOKEN: "88888:LEAK_CHECK_TOKEN" },
    fetchHandler(url) {
      throw new Error(`Timeout fetching ${url}`);
    },
  });
  assert.throws(
    () => failCtx.sendWeeklyReviewPrompt(new Date("2026-12-20T20:00:00+03:00")),
    (err) =>
      !err.message.includes("LEAK_CHECK_TOKEN") &&
      err.message.includes("/bot[REDACTED]")
  );
  for (const line of logs) {
    assert.equal(line.includes("LEAK_CHECK_TOKEN"), false);
  }
});
