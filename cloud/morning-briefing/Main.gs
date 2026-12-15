/**
 * Jarvis OS — Morning Briefing Entrypoints & Trigger Installer
 *
 * Orchestrates fault-tolerant morning briefing delivery, Sunday evening
 * weekly review reminders, and idempotent Europe/Istanbul trigger setup.
 */

const TRIGGER_HANDLERS_ = {
  MORNING_BRIEFING: "sendMorningBriefing",
  WEEKLY_REVIEW: "sendWeeklyReviewPrompt",
};

/**
 * Formats an error into a concise string with any secrets redacted.
 *
 * @param {*} err Caught error value.
 * @param {Object=} config Optional loaded config used for secret redaction.
 * @return {string}
 */
function sanitizeErrorMessage_(err, config) {
  let message =
    err && err.message ? String(err.message) : String(err || "Unknown error");

  if (config) {
    const secrets = [
      config.notionToken,
      config.telegramBotToken,
      config.linearApiKey,
    ];
    for (let i = 0; i < secrets.length; i++) {
      if (secrets[i]) {
        message = message.split(secrets[i]).join("[REDACTED]");
      }
    }
  }

  return message;
}

/**
 * Extracts a Date override when called from tests while safely ignoring
 * Google Apps Script time-driven trigger event objects.
 *
 * @param {*} arg Trigger event object, optional Date, or undefined.
 * @return {Date}
 */
function resolveTriggerDate_(arg) {
  if (
    Object.prototype.toString.call(arg) === "[object Date]" &&
    !isNaN(arg.getTime())
  ) {
    return arg;
  }
  return new Date();
}

/**
 * Queries Google Calendar, Notion Tasks, optional Linear assigned issues, and
 * Notion Kendime Notlar inside independent try/catch blocks, formats the
 * Turkish HTML briefing, and sends it to Telegram. A single source failure
 * never blocks the remaining sections.
 *
 * @param {*=} triggerEventOrDate GAS time-driven event object or optional Date.
 * @return {{chunksSent: number, errors: Array<string>}}
 */
function sendMorningBriefing(triggerEventOrDate) {
  const config = loadConfig();
  const referenceDate = resolveTriggerDate_(triggerEventOrDate);
  const todayIso = getTodayIsoTrt(referenceDate);
  const dateLabel = formatTurkishDate(referenceDate);

  const errors = [];
  let events = null;
  let tasksSummary = null;
  let linearIssues = null;
  let dueNotes = null;

  try {
    events = fetchTodayCalendarEvents(referenceDate);
  } catch (err) {
    const detail = sanitizeErrorMessage_(err, config);
    Logger.log("Calendar fetch failed: " + detail);
    errors.push("Google Takvim: " + detail);
  }

  try {
    tasksSummary = fetchTasksSummary(config, todayIso);
  } catch (err) {
    const detail = sanitizeErrorMessage_(err, config);
    Logger.log("Notion Tasks fetch failed: " + detail);
    errors.push("Notion Görevler (Tasks & Weekly Tracker): " + detail);
  }

  try {
    dueNotes = fetchDueNotes(config, todayIso);
  } catch (err) {
    const detail = sanitizeErrorMessage_(err, config);
    Logger.log("Notion Kendime Notlar fetch failed: " + detail);
    errors.push("Notion Kendime Notlar: " + detail);
  }

  if (config.linearEnabled) {
    try {
      linearIssues = fetchDueLinearIssues(config, todayIso);
    } catch (err) {
      const detail = sanitizeErrorMessage_(err, config);
      Logger.log("Linear fetch failed: " + detail);
      errors.push("Linear: " + detail);
    }
  }

  const htmlMessage = formatMorningBriefing({
    dateLabel: dateLabel,
    todayIso: todayIso,
    events: events,
    tasksSummary: tasksSummary,
    dueNotes: dueNotes,
    linearEnabled: Boolean(config.linearEnabled),
    linearIssues: linearIssues,
    errors: errors,
  });

  const delivery = sendTelegramMessage(config, htmlMessage);
  Logger.log(
    "Morning briefing delivered (" +
      delivery.chunksSent +
      " chunk(s), " +
      errors.length +
      " source error(s))."
  );

  return {
    chunksSent: delivery.chunksSent,
    errors: errors,
  };
}

/**
 * Sends the Sunday 20:00 TRT weekly review prompt to Telegram.
 *
 * @param {*=} triggerEventOrDate GAS time-driven event object or optional Date.
 * @return {{chunksSent: number}}
 */
function sendWeeklyReviewPrompt(triggerEventOrDate) {
  const config = loadConfig();
  const referenceDate = resolveTriggerDate_(triggerEventOrDate);
  const dateLabel = formatTurkishDate(referenceDate);
  const htmlMessage = formatWeeklyReviewPrompt(dateLabel);
  const delivery = sendTelegramMessage(config, htmlMessage);

  Logger.log(
    "Weekly review prompt delivered (" + delivery.chunksSent + " chunk(s))."
  );

  return delivery;
}

/**
 * Idempotently installs the 2 required Europe/Istanbul time-driven triggers:
 *   1. Daily `sendMorningBriefing` at 08:00 TRT
 *   2. Weekly `sendWeeklyReviewPrompt` on Sunday at 20:00 TRT
 *
 * Safe to re-run: deletes existing triggers for these handlers first so
 * duplicate schedules are never created.
 *
 * @return {{deleted: number, created: number}}
 */
function setupTriggers() {
  const managedHandlers = [
    TRIGGER_HANDLERS_.MORNING_BRIEFING,
    TRIGGER_HANDLERS_.WEEKLY_REVIEW,
  ];
  const existingTriggers = ScriptApp.getProjectTriggers() || [];
  let deleted = 0;

  for (let i = 0; i < existingTriggers.length; i++) {
    const trigger = existingTriggers[i];
    if (managedHandlers.indexOf(trigger.getHandlerFunction()) !== -1) {
      ScriptApp.deleteTrigger(trigger);
      deleted++;
    }
  }

  ScriptApp.newTrigger(TRIGGER_HANDLERS_.MORNING_BRIEFING)
    .timeBased()
    .everyDays(1)
    .atHour(8)
    .nearMinute(0)
    .inTimezone(TRT_TIMEZONE)
    .create();

  ScriptApp.newTrigger(TRIGGER_HANDLERS_.WEEKLY_REVIEW)
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(20)
    .nearMinute(0)
    .inTimezone(TRT_TIMEZONE)
    .create();

  Logger.log(
    "Triggers synchronized: deleted " +
      deleted +
      " old trigger(s), created 2 active triggers in " +
      TRT_TIMEZONE +
      "."
  );

  return { deleted: deleted, created: 2 };
}

/**
 * Manual Apps Script editor test entrypoint for the morning briefing.
 *
 * @return {{chunksSent: number, errors: Array<string>}}
 */
function testBriefingNow() {
  return sendMorningBriefing();
}

/**
 * Manual Apps Script editor test entrypoint for the Sunday weekly review prompt.
 *
 * @return {{chunksSent: number}}
 */
function testWeeklyPromptNow() {
  return sendWeeklyReviewPrompt();
}
