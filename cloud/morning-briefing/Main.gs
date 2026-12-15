/**
 * Jarvis OS — Morning Briefing Entrypoints & Trigger Installer
 *
 * Orchestrates fault-tolerant morning briefing delivery, Sunday evening
 * weekly review reminders, and idempotent Europe/Istanbul trigger setup.
 */

const TRIGGER_HANDLERS_ = {
  MORNING_BRIEFING: "sendMorningBriefing",
  WEEKLY_REVIEW: "sendWeeklyReviewPrompt",
  URGENT_GMAIL_CHECK: "checkUrgentEmails",
  WEEKEND_NEWS: "sendWeekendNewsDigest",
};

const SUPPORTED_GMAIL_TRIGGER_MINUTES_ = [1, 5, 10, 15, 30];
const SCRIPT_LOCK_TIMEOUT_MS_ = 10000;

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

  message = message.replace(/\/bot[^/\s]+/gi, "/bot[REDACTED]");
  return message;
}

/**
 * Delivers a Telegram HTML message while ensuring any thrown error has all
 * secrets redacted before reaching Stackdriver logs or GAS trigger emails.
 *
 * @param {Object} config
 * @param {string} htmlMessage
 * @param {string} contextLabel
 * @return {{chunksSent: number}}
 */
function deliverTelegramSafely_(config, htmlMessage, contextLabel) {
  try {
    return sendTelegramMessage(config, htmlMessage);
  } catch (err) {
    const detail = sanitizeErrorMessage_(err, config);
    Logger.log(contextLabel + " delivery failed: " + detail);
    throw new Error(detail);
  }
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
  let gmailEnabled = false;
  let urgentEmails = null;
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

  if (config.gmailAlertEnabled && typeof fetchUrgentEmails === "function") {
    gmailEnabled = true;
    try {
      urgentEmails = fetchUrgentEmails(config);
    } catch (err) {
      const detail = sanitizeErrorMessage_(err, config);
      Logger.log("Gmail fetch failed: " + detail);
      errors.push("Gmail: " + detail);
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
    gmailEnabled: gmailEnabled,
    urgentEmails: urgentEmails,
    errors: errors,
  });

  const delivery = deliverTelegramSafely_(
    config,
    htmlMessage,
    "Morning briefing"
  );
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
 * Acquires the Apps Script execution lock if LockService is available.
 *
 * @return {Object|null} Lock instance if acquired, null if LockService absent.
 */
function acquireScriptLockIfAvailable_() {
  if (
    typeof LockService === "undefined" ||
    !LockService ||
    typeof LockService.getScriptLock !== "function"
  ) {
    return null;
  }
  const lock = LockService.getScriptLock();
  if (!lock || typeof lock.tryLock !== "function") {
    return null;
  }
  if (!lock.tryLock(SCRIPT_LOCK_TIMEOUT_MS_)) {
    return false;
  }
  return lock;
}

/**
 * Polls recent unread Gmail threads for newly arrived urgent emails and
 * pushes an instant Turkish Telegram alert when unalerted matches are found.
 * Commits ALERTED_GMAIL_IDS only after Telegram delivery succeeds.
 *
 * @param {*=} _triggerEvent Optional GAS time-driven trigger event object.
 * @return {{alertedCount: number, chunksSent: number, skipped?: boolean}}
 */
function checkUrgentEmails(_triggerEvent) {
  const config = loadConfig();
  if (!config.gmailAlertEnabled) {
    Logger.log("Urgent Gmail alerts disabled via GMAIL_ALERT_ENABLED.");
    return { alertedCount: 0, chunksSent: 0, skipped: true };
  }

  const lock = acquireScriptLockIfAvailable_();
  if (lock === false) {
    Logger.log("Skipping urgent Gmail check: another run holds the script lock.");
    return { alertedCount: 0, chunksSent: 0, skipped: true };
  }

  try {
    const urgentEmails = fetchUrgentEmails(config);
    const unalerted = findUnalertedEmails(urgentEmails);

    if (unalerted.length === 0) {
      Logger.log("No new urgent Gmail messages found.");
      return { alertedCount: 0, chunksSent: 0 };
    }

    const htmlMessage = formatUrgentEmailAlert(unalerted);
    const delivery = deliverTelegramSafely_(
      config,
      htmlMessage,
      "Urgent Gmail alert"
    );

    recordAlertedEmails(unalerted);
    Logger.log(
      "Urgent Gmail alert delivered (" +
        unalerted.length +
        " email(s), " +
        delivery.chunksSent +
        " chunk(s))."
    );
    return {
      alertedCount: unalerted.length,
      chunksSent: delivery.chunksSent,
    };
  } finally {
    if (lock && typeof lock.releaseLock === "function") {
      try {
        lock.releaseLock();
      } catch (e) {
        // Ignore lock release failures.
      }
    }
  }
}

/**
 * Reads whether GMAIL_ALERT_ENABLED is active in ScriptProperties (default true).
 *
 * @return {boolean}
 */
function resolveGmailAlertEnabled_() {
  let rawEnabled = null;
  try {
    const scriptProps = PropertiesService.getScriptProperties();
    if (scriptProps && typeof scriptProps.getProperty === "function") {
      rawEnabled = scriptProps.getProperty("GMAIL_ALERT_ENABLED");
    } else if (scriptProps && typeof scriptProps.getProperties === "function") {
      rawEnabled = (scriptProps.getProperties() || {}).GMAIL_ALERT_ENABLED;
    }
  } catch (err) {
    rawEnabled = null;
  }
  return parseBoolean_(rawEnabled, true);
}

/**
 * Resolves GMAIL_ALERT_INTERVAL_MINUTES to a GAS-supported everyMinutes()
 * value (1, 5, 10, 15, or 30), defaulting to 15.
 *
 * @return {number}
 */
function resolveGmailTriggerIntervalMinutes_() {
  let rawInterval = null;
  try {
    const scriptProps = PropertiesService.getScriptProperties();
    if (scriptProps && typeof scriptProps.getProperty === "function") {
      rawInterval = scriptProps.getProperty("GMAIL_ALERT_INTERVAL_MINUTES");
    } else if (scriptProps && typeof scriptProps.getProperties === "function") {
      rawInterval = (scriptProps.getProperties() || {})
        .GMAIL_ALERT_INTERVAL_MINUTES;
    }
  } catch (err) {
    rawInterval = null;
  }

  const requested = parsePositiveInt_(rawInterval, 15);
  if (SUPPORTED_GMAIL_TRIGGER_MINUTES_.indexOf(requested) !== -1) {
    return requested;
  }

  let closest = 15;
  let minDiff = Infinity;
  for (let i = 0; i < SUPPORTED_GMAIL_TRIGGER_MINUTES_.length; i++) {
    const candidate = SUPPORTED_GMAIL_TRIGGER_MINUTES_[i];
    const diff = Math.abs(candidate - requested);
    if (diff < minDiff) {
      minDiff = diff;
      closest = candidate;
    }
  }
  return closest;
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
  const delivery = deliverTelegramSafely_(
    config,
    htmlMessage,
    "Weekly review prompt"
  );

  Logger.log(
    "Weekly review prompt delivered (" + delivery.chunksSent + " chunk(s))."
  );

  return delivery;
}

/**
 * Fetches curated public RSS/Atom feeds across 5 categories, formats the
 * Turkish HTML weekend news digest, and delivers it to Telegram.
 *
 * @param {*=} triggerEventOrDate GAS time-driven event object or optional Date.
 * @return {{chunksSent: number, errors: Array<string>}}
 */
function sendWeekendNewsDigest(triggerEventOrDate) {
  const config = loadConfig();
  const referenceDate = resolveTriggerDate_(triggerEventOrDate);
  const dateLabel = formatTurkishDate(referenceDate);
  const digest = fetchWeekendNewsDigest(referenceDate);
  const errors = Array.isArray(digest && digest.errors) ? digest.errors : [];

  const htmlMessage = formatWeekendNewsDigest({
    dateLabel: dateLabel,
    categories: (digest && digest.categories) || [],
    errors: errors,
  });

  const delivery = deliverTelegramSafely_(
    config,
    htmlMessage,
    "Weekend news digest"
  );
  Logger.log(
    "Weekend news digest delivered (" +
      delivery.chunksSent +
      " chunk(s), " +
      errors.length +
      " feed error(s))."
  );

  return {
    chunksSent: delivery.chunksSent,
    errors: errors,
  };
}

/**
 * Idempotently installs the 4 Europe/Istanbul time-driven triggers:
 *   1. Daily `sendMorningBriefing` at 08:00 TRT
 *   2. Weekly `sendWeeklyReviewPrompt` on Sunday at 20:00 TRT
 *   3. Periodic `checkUrgentEmails` every N minutes (default 15)
 *   4. Weekly `sendWeekendNewsDigest` on Saturday at 10:00 TRT
 *
 * Safe to re-run: deletes existing triggers for these handlers first so
 * duplicate schedules are never created.
 *
 * @return {{deleted: number, created: number, gmailIntervalMinutes: number}}
 */
function setupTriggers() {
  const managedHandlers = [
    TRIGGER_HANDLERS_.MORNING_BRIEFING,
    TRIGGER_HANDLERS_.WEEKLY_REVIEW,
    TRIGGER_HANDLERS_.URGENT_GMAIL_CHECK,
    TRIGGER_HANDLERS_.WEEKEND_NEWS,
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

  const gmailEnabled = resolveGmailAlertEnabled_();
  const gmailIntervalMinutes = resolveGmailTriggerIntervalMinutes_();
  let created = 0;

  ScriptApp.newTrigger(TRIGGER_HANDLERS_.MORNING_BRIEFING)
    .timeBased()
    .everyDays(1)
    .atHour(8)
    .nearMinute(0)
    .inTimezone(TRT_TIMEZONE)
    .create();
  created++;

  ScriptApp.newTrigger(TRIGGER_HANDLERS_.WEEKLY_REVIEW)
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(20)
    .nearMinute(0)
    .inTimezone(TRT_TIMEZONE)
    .create();
  created++;

  if (gmailEnabled) {
    ScriptApp.newTrigger(TRIGGER_HANDLERS_.URGENT_GMAIL_CHECK)
      .timeBased()
      .everyMinutes(gmailIntervalMinutes)
      .create();
    created++;
  }

  ScriptApp.newTrigger(TRIGGER_HANDLERS_.WEEKEND_NEWS)
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SATURDAY)
    .atHour(10)
    .nearMinute(0)
    .inTimezone(TRT_TIMEZONE)
    .create();
  created++;

  Logger.log(
    "Triggers synchronized: deleted " +
      deleted +
      " old trigger(s), created " +
      created +
      " active trigger(s) in " +
      TRT_TIMEZONE +
      " (Gmail: " +
      (gmailEnabled ? gmailIntervalMinutes + "m" : "disabled") +
      ")."
  );

  return {
    deleted: deleted,
    created: created,
    gmailEnabled: gmailEnabled,
    gmailIntervalMinutes: gmailIntervalMinutes,
  };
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

/**
 * Manual Apps Script editor test entrypoint for instant Gmail urgent alerts.
 *
 * @return {{alertedCount: number, chunksSent: number}}
 */
function testUrgentEmailCheckNow() {
  return checkUrgentEmails();
}

/**
 * Manual Apps Script editor test entrypoint for the Saturday weekend news digest.
 *
 * @return {{chunksSent: number, errors: Array<string>}}
 */
function testWeekendNewsNow() {
  return sendWeekendNewsDigest();
}
