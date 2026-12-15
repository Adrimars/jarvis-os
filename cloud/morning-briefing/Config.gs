/**
 * Jarvis OS — Morning Briefing Configuration & TRT Date Helpers
 *
 * Reads all secrets and Notion database IDs strictly from Google Apps Script
 * PropertiesService (ScriptProperties). Never hardcode tokens or chat IDs.
 */

const TRT_TIMEZONE = "Europe/Istanbul";
const NOTION_API_VERSION = "2022-06-28";
const DEFAULT_LINEAR_LOOKAHEAD_DAYS_ = 3;
const DEFAULT_GMAIL_ALERT_INTERVAL_MINUTES_ = 15;
const DEFAULT_GMAIL_ALERT_KEYWORDS_ = [
  "internship",
  "staj",
  "interview",
  "mülakat",
  "deadline",
  "exam",
  "sınav",
  "acil",
  "urgent",
];

const REQUIRED_SCRIPT_PROPERTIES_ = [
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
  "NOTION_TOKEN",
  "NOTION_TASKS_DB_ID",
  "NOTION_NOTES_DB_ID",
];

const TURKISH_WEEKDAYS_ = [
  "",
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
  "Pazar",
];

const TURKISH_MONTHS_ = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

/**
 * Parses a non-negative integer value from Script Properties with a fallback.
 *
 * @param {*} rawValue
 * @param {number} defaultValue
 * @return {number}
 */
function parseNonNegativeInt_(rawValue, defaultValue) {
  if (rawValue === undefined || rawValue === null) {
    return defaultValue;
  }
  const trimmed = String(rawValue).trim();
  if (!trimmed) {
    return defaultValue;
  }
  const parsed = Number(trimmed);
  if (!isFinite(parsed) || parsed < 0) {
    return defaultValue;
  }
  return Math.floor(parsed);
}

/**
 * Parses a positive integer value from Script Properties with a fallback.
 *
 * @param {*} rawValue
 * @param {number} defaultValue
 * @return {number}
 */
function parsePositiveInt_(rawValue, defaultValue) {
  const parsed = parseNonNegativeInt_(rawValue, defaultValue);
  return parsed > 0 ? parsed : defaultValue;
}

/**
 * Parses a boolean flag from Script Properties with a fallback.
 *
 * @param {*} rawValue
 * @param {boolean} defaultValue
 * @return {boolean}
 */
function parseBoolean_(rawValue, defaultValue) {
  if (rawValue === undefined || rawValue === null) {
    return defaultValue;
  }
  if (typeof rawValue === "boolean") {
    return rawValue;
  }
  const normalized = String(rawValue).trim().toLowerCase();
  if (!normalized) {
    return defaultValue;
  }
  if (
    normalized === "true" ||
    normalized === "1" ||
    normalized === "yes" ||
    normalized === "on"
  ) {
    return true;
  }
  if (
    normalized === "false" ||
    normalized === "0" ||
    normalized === "no" ||
    normalized === "off"
  ) {
    return false;
  }
  return defaultValue;
}

/**
 * Normalizes a string token for case-insensitive bilingual matching.
 *
 * @param {*} value
 * @return {string}
 */
function normalizeMatchText_(value) {
  if (value === undefined || value === null) {
    return "";
  }
  return String(value).trim().toLowerCase().replace(/i\u0307/g, "i");
}

/**
 * Folds Turkish diacritics and dotless "ı" to ASCII equivalents so ASCII emails
 * (e.g. "Mulakat", "Sinav") match Turkish keywords (e.g. "mülakat", "sınav").
 *
 * @param {*} value
 * @return {string}
 */
function foldTurkishAscii_(value) {
  let normalized = normalizeMatchText_(value);
  if (!normalized) {
    return "";
  }
  if (typeof normalized.normalize === "function") {
    normalized = normalized.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  return normalized.replace(/\u0131/g, "i");
}

/**
 * Parses a comma-separated list from Script Properties into unique normalized tokens.
 *
 * @param {*} rawValue
 * @return {string[]}
 */
function parseCsvList_(rawValue) {
  if (typeof rawValue !== "string") {
    return [];
  }
  const parts = rawValue.split(",");
  const seen = {};
  const result = [];
  for (let i = 0; i < parts.length; i++) {
    const token = normalizeMatchText_(parts[i]);
    if (token && !seen[token]) {
      seen[token] = true;
      result.push(token);
    }
  }
  return result;
}

/**
 * Loads required credentials, Notion database IDs, and optional integration
 * settings from Script Properties. Throws an error listing all missing or
 * blank required keys.
 *
 * @return {{
 *   telegramBotToken: string,
 *   telegramChatId: string,
 *   notionToken: string,
 *   notionTasksDbId: string,
 *   notionNotesDbId: string,
 *   linearEnabled: boolean,
 *   linearApiKey: string,
 *   linearLookaheadDays: number,
 *   gmailAlertEnabled: boolean,
 *   gmailAlertIncludeImportant: boolean,
 *   gmailAlertSenders: string[],
 *   gmailAlertKeywords: string[],
 *   gmailAlertIntervalMinutes: number,
 *   timeZone: string,
 *   notionApiVersion: string
 * }}
 */
function loadConfig() {
  const props = PropertiesService.getScriptProperties().getProperties() || {};
  const resolved = {};
  const missing = [];

  for (let i = 0; i < REQUIRED_SCRIPT_PROPERTIES_.length; i++) {
    const key = REQUIRED_SCRIPT_PROPERTIES_[i];
    const rawValue = props[key];
    const trimmed = typeof rawValue === "string" ? rawValue.trim() : "";

    if (!trimmed) {
      missing.push(key);
    } else {
      resolved[key] = trimmed;
    }
  }

  if (missing.length > 0) {
    throw new Error(
      "Missing required Script Properties: " +
        missing.join(", ") +
        ". Configure them in Project Settings > Script Properties."
    );
  }

  const rawLinearApiKey = props.LINEAR_API_KEY;
  const linearApiKey =
    typeof rawLinearApiKey === "string" ? rawLinearApiKey.trim() : "";
  const linearLookaheadDays = parseNonNegativeInt_(
    props.LINEAR_LOOKAHEAD_DAYS,
    DEFAULT_LINEAR_LOOKAHEAD_DAYS_
  );

  const gmailAlertEnabled = parseBoolean_(props.GMAIL_ALERT_ENABLED, true);
  const gmailAlertIncludeImportant = parseBoolean_(
    props.GMAIL_ALERT_INCLUDE_IMPORTANT,
    false
  );
  const gmailAlertSenders = parseCsvList_(props.GMAIL_ALERT_SENDERS);
  const parsedGmailKeywords = parseCsvList_(props.GMAIL_ALERT_KEYWORDS);
  const gmailAlertKeywords =
    parsedGmailKeywords.length > 0
      ? parsedGmailKeywords
      : DEFAULT_GMAIL_ALERT_KEYWORDS_.slice();
  const gmailAlertIntervalMinutes = parsePositiveInt_(
    props.GMAIL_ALERT_INTERVAL_MINUTES,
    DEFAULT_GMAIL_ALERT_INTERVAL_MINUTES_
  );

  return {
    telegramBotToken: resolved.TELEGRAM_BOT_TOKEN,
    telegramChatId: resolved.TELEGRAM_CHAT_ID,
    notionToken: resolved.NOTION_TOKEN,
    notionTasksDbId: resolved.NOTION_TASKS_DB_ID,
    notionNotesDbId: resolved.NOTION_NOTES_DB_ID,
    linearEnabled: Boolean(linearApiKey),
    linearApiKey: linearApiKey,
    linearLookaheadDays: linearLookaheadDays,
    gmailAlertEnabled: gmailAlertEnabled,
    gmailAlertIncludeImportant: gmailAlertIncludeImportant,
    gmailAlertSenders: gmailAlertSenders,
    gmailAlertKeywords: gmailAlertKeywords,
    gmailAlertIntervalMinutes: gmailAlertIntervalMinutes,
    timeZone: TRT_TIMEZONE,
    notionApiVersion: NOTION_API_VERSION,
  };
}

/**
 * Resolves an optional Date argument to a valid Date instance.
 *
 * @param {Date=} now Optional reference date (defaults to current time).
 * @return {Date}
 */
function resolveDate_(now) {
  if (now === undefined || now === null) {
    return new Date();
  }
  const date = now instanceof Date ? now : new Date(now);
  if (isNaN(date.getTime())) {
    throw new Error("Invalid Date passed to TRT date helper.");
  }
  return date;
}

/**
 * Parses an ISO date string ("YYYY-MM-DD") into numeric parts.
 *
 * @param {string} isoDate
 * @return {{year: number, month: number, day: number}}
 */
function parseIsoDateParts_(isoDate) {
  const parts = String(isoDate).split("-");
  return {
    year: Number(parts[0]),
    month: Number(parts[1]),
    day: Number(parts[2]),
  };
}

/**
 * Adds a signed number of days to an ISO calendar date ("YYYY-MM-DD")
 * using pure UTC arithmetic.
 *
 * @param {string} isoDate Base ISO date ("YYYY-MM-DD").
 * @param {number} days Number of days to add.
 * @return {string} Resulting ISO date ("YYYY-MM-DD").
 */
function addDaysToIsoDate(isoDate, days) {
  const match = String(isoDate || "")
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error("Invalid ISO date: " + isoDate);
  }
  const offset = isFinite(Number(days)) ? Math.floor(Number(days)) : 0;
  const utc = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + offset)
  );
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utc.getUTCDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

/**
 * Returns the ISO-8601 UTC offset string for TRT_TIMEZONE (e.g. "+03:00").
 *
 * @param {Date=} now Optional reference date.
 * @return {string}
 */
function getTrtOffsetString_(now) {
  const date = resolveDate_(now);
  const rawOffset = Utilities.formatDate(date, TRT_TIMEZONE, "XXX");
  return /^[+-]\d{2}:\d{2}$/.test(rawOffset) ? rawOffset : "+03:00";
}

/**
 * Returns today's ISO date string ("YYYY-MM-DD") in Europe/Istanbul (TRT).
 *
 * @param {Date=} now Optional reference date.
 * @return {string}
 */
function getTodayIsoTrt(now) {
  const date = resolveDate_(now);
  return Utilities.formatDate(date, TRT_TIMEZONE, "yyyy-MM-dd");
}

/**
 * Returns ISO day of week in Europe/Istanbul (1 = Monday ... 7 = Sunday).
 *
 * @param {Date=} now Optional reference date.
 * @return {number}
 */
function getDayOfWeekTrt(now) {
  const iso = getTodayIsoTrt(now);
  const parts = parseIsoDateParts_(iso);
  const utcDay = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day)
  ).getUTCDay();
  return utcDay === 0 ? 7 : utcDay;
}

/**
 * Formats a date in Turkish for TRT, e.g. "Perşembe, 10 Aralık 2026".
 *
 * @param {Date=} now Optional reference date.
 * @return {string}
 */
function formatTurkishDate(now) {
  const iso = getTodayIsoTrt(now);
  const parts = parseIsoDateParts_(iso);
  const dayOfWeek = getDayOfWeekTrt(now);
  const weekdayName = TURKISH_WEEKDAYS_[dayOfWeek];
  const monthName = TURKISH_MONTHS_[parts.month - 1];
  return weekdayName + ", " + parts.day + " " + monthName + " " + parts.year;
}
