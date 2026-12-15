/**
 * Jarvis OS — Turkish Telegram Briefing & Weekly Review Formatter
 *
 * Formats Calendar, Notion Tasks, Weekly Progress, and due `Kendime Notlar`
 * items into clean, scannable Turkish messages using Telegram HTML parse mode.
 */

const MAX_WEEKLY_GOALS_ = 7;

/**
 * Escapes HTML special characters (&, <, >) for safe Telegram HTML parsing.
 *
 * @param {*} text Input value to escape.
 * @return {string}
 */
function escapeHtml(text) {
  if (text === null || text === undefined) {
    return "";
  }
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Validates that a URL uses http(s) and escapes HTML attribute characters.
 *
 * @param {string} url
 * @return {string} Safe escaped URL, or "" if invalid/unsupported scheme.
 */
function sanitizeHttpUrl_(url) {
  const trimmed = url ? String(url).trim() : "";
  if (!/^https?:\/\//i.test(trimmed)) {
    return "";
  }
  return escapeHtml(trimmed).replace(/"/g, "&quot;");
}

/**
 * Formats an ISO date ("YYYY-MM-DD") into Turkish "DD.MM.YYYY" format.
 *
 * @param {string} isoDate
 * @return {string}
 */
function formatTurkishShortDate_(isoDate) {
  if (!isoDate) {
    return "";
  }
  const match = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return String(isoDate);
  }
  return match[3] + "." + match[2] + "." + match[1];
}

/**
 * Formats a single task bullet line with overdue/priority badges and metadata.
 *
 * @param {Object} task
 * @param {boolean} includeDueDate
 * @return {string}
 */
function formatTaskLine_(task, includeDueDate) {
  const badges = [];
  if (task.isOverdue) {
    badges.push("<b>[Gecikmiş]</b>");
  }
  if (task.priority) {
    badges.push("[" + escapeHtml(task.priority) + "]");
  }

  const meta = [];
  if (task.area) {
    meta.push(escapeHtml(task.area));
  }
  if (includeDueDate && task.dueDate) {
    meta.push(escapeHtml(formatTurkishShortDate_(task.dueDate)));
  }

  const prefix = badges.length > 0 ? badges.join(" ") + " " : "";
  const suffix = meta.length > 0 ? " <i>(" + meta.join(" · ") + ")</i>" : "";
  return "• " + prefix + escapeHtml(task.title) + suffix;
}

/**
 * Formats the Calendar section of the morning briefing.
 *
 * @param {Array<Object>|null} events
 * @return {string}
 */
function formatCalendarSection_(events) {
  const lines = ["📅 <b>Bugünün Takvimi</b>"];

  if (events === null || events === undefined) {
    lines.push("<i>Takvim verisi alınamadı (aşağıdaki sistem notuna bak).</i>");
    return lines.join("\n");
  }

  if (events.length === 0) {
    lines.push("<i>Bugün için planlanmış etkinlik yok.</i>");
    return lines.join("\n");
  }

  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const timeLabel = event.isAllDay
      ? "Tüm Gün"
      : escapeHtml(event.startTime) + "–" + escapeHtml(event.endTime);
    const locationPart = event.location
      ? " <i>(" + escapeHtml(event.location) + ")</i>"
      : "";
    lines.push(
      "• <b>" + timeLabel + "</b> — " + escapeHtml(event.title) + locationPart
    );
  }

  return lines.join("\n");
}

/**
 * Formats the Priority Tasks & Overdue section of the morning briefing.
 *
 * @param {Object|null} tasksSummary
 * @return {string}
 */
function formatPriorityTasksSection_(tasksSummary) {
  const lines = ["✅ <b>Bugünün Öncelikli Görevleri &amp; Gecikenler</b>"];

  if (!tasksSummary) {
    lines.push("<i>Görev verisi alınamadı (aşağıdaki sistem notuna bak).</i>");
    return lines.join("\n");
  }

  const tasks = Array.isArray(tasksSummary.priorityTasks)
    ? tasksSummary.priorityTasks
    : [].concat(tasksSummary.overdue || [], tasksSummary.dueToday || []);

  if (tasks.length === 0) {
    lines.push("<i>Bugün için açık veya gecikmiş görev yok.</i>");
    return lines.join("\n");
  }

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    lines.push(formatTaskLine_(task, Boolean(task.isOverdue)));
  }

  return lines.join("\n");
}

/**
 * Formats the open "Bu Haftanın Ana Hedefleri" section (excludes completed tasks).
 *
 * @param {Object|null} tasksSummary
 * @return {string}
 */
function formatWeeklyGoalsSection_(tasksSummary) {
  const lines = ["🚀 <b>Bu Haftanın Ana Hedefleri</b>"];

  if (!tasksSummary) {
    lines.push("<i>Haftalık hedefler alınamadı.</i>");
    return lines.join("\n");
  }

  const weeklyOpen = Array.isArray(tasksSummary.weeklyOpen)
    ? tasksSummary.weeklyOpen
    : [];

  if (weeklyOpen.length === 0) {
    lines.push("<i>Bu hafta için açık hedef yok.</i>");
    return lines.join("\n");
  }

  const limit = Math.min(weeklyOpen.length, MAX_WEEKLY_GOALS_);
  for (let i = 0; i < limit; i++) {
    lines.push(formatTaskLine_(weeklyOpen[i], Boolean(weeklyOpen[i].dueDate)));
  }

  if (weeklyOpen.length > limit) {
    lines.push("<i>+" + (weeklyOpen.length - limit) + " hedef daha...</i>");
  }

  return lines.join("\n");
}

/**
 * Formats a single Linear issue line with optional overdue badge and metadata.
 *
 * @param {Object} issue
 * @param {boolean} includeDueDate
 * @return {string}
 */
function formatLinearIssueLine_(issue, includeDueDate) {
  const overdueBadge = issue.isOverdue ? "<b>[Gecikmiş]</b> " : "";
  const safeUrl = sanitizeHttpUrl_(issue.url);
  let identifierPart = "";
  if (issue.identifier) {
    const escapedId = escapeHtml(issue.identifier);
    identifierPart = safeUrl
      ? '<a href="' + safeUrl + '"><b>' + escapedId + "</b></a> — "
      : "<b>" + escapedId + "</b> — ";
  }

  const meta = [];
  if (issue.team) {
    meta.push(escapeHtml(issue.team));
  }
  if (issue.state) {
    meta.push(escapeHtml(issue.state));
  }
  if (includeDueDate && issue.dueDate) {
    meta.push(escapeHtml(formatTurkishShortDate_(issue.dueDate)));
  }
  const suffix = meta.length > 0 ? " <i>(" + meta.join(" · ") + ")</i>" : "";

  return "• " + overdueBadge + identifierPart + escapeHtml(issue.title) + suffix;
}

/**
 * Formats an upcoming Linear day group header with optional Bugün/Yarın label.
 *
 * @param {string} dueDate
 * @param {string=} todayIso
 * @param {string=} tomorrowIso
 * @return {string}
 */
function formatLinearDayHeader_(dueDate, todayIso, tomorrowIso) {
  if (!dueDate) {
    return "<b>Tarihsiz</b>";
  }
  const formatted = escapeHtml(formatTurkishShortDate_(dueDate));
  if (todayIso && dueDate === todayIso) {
    return "<b>" + formatted + " (Bugün)</b>";
  }
  if (tomorrowIso && dueDate === tomorrowIso) {
    return "<b>" + formatted + " (Yarın)</b>";
  }
  return "<b>" + formatted + "</b>";
}

/**
 * Formats the optional Linear assigned issues section, grouped day by day
 * (overdue issues first, then each upcoming due date).
 *
 * @param {Array<Object>|null} linearIssues
 * @param {string=} todayIso Optional TRT ISO date ("YYYY-MM-DD") for Bugün/Yarın labels.
 * @return {string}
 */
function formatLinearIssuesSection_(linearIssues, todayIso) {
  const lines = ["📌 <b>Linear Görevleri</b>"];

  if (linearIssues === null || linearIssues === undefined) {
    lines.push("<i>Linear verisi alınamadı (aşağıdaki sistem notuna bak).</i>");
    return lines.join("\n");
  }

  if (linearIssues.length === 0) {
    lines.push("<i>Yaklaşan veya gecikmiş Linear görevi yok.</i>");
    return lines.join("\n");
  }

  const cleanTodayIso =
    todayIso && /^\d{4}-\d{2}-\d{2}$/.test(String(todayIso))
      ? String(todayIso)
      : "";
  const tomorrowIso =
    cleanTodayIso && typeof addDaysToIsoDate === "function"
      ? addDaysToIsoDate(cleanTodayIso, 1)
      : "";

  const overdueIssues = [];
  const upcomingByDate = {};
  const upcomingDates = [];

  for (let i = 0; i < linearIssues.length; i++) {
    const issue = linearIssues[i];
    if (issue.isOverdue) {
      overdueIssues.push(issue);
      continue;
    }
    const dateKey = issue.dueDate || "";
    if (!Object.prototype.hasOwnProperty.call(upcomingByDate, dateKey)) {
      upcomingByDate[dateKey] = [];
      upcomingDates.push(dateKey);
    }
    upcomingByDate[dateKey].push(issue);
  }

  if (overdueIssues.length > 0) {
    lines.push("");
    lines.push("<b>Gecikenler</b>");
    for (let i = 0; i < overdueIssues.length; i++) {
      lines.push(formatLinearIssueLine_(overdueIssues[i], true));
    }
  }

  for (let d = 0; d < upcomingDates.length; d++) {
    const dateKey = upcomingDates[d];
    const dayIssues = upcomingByDate[dateKey];
    lines.push("");
    lines.push(formatLinearDayHeader_(dateKey, cleanTodayIso, tomorrowIso));
    for (let i = 0; i < dayIssues.length; i++) {
      lines.push(formatLinearIssueLine_(dayIssues[i], false));
    }
  }

  return lines.join("\n");
}

/**
 * Formats the due `Kendime Notlar` reminders section.
 *
 * @param {Array<Object>|null} dueNotes
 * @return {string}
 */
function formatDueNotesSection_(dueNotes) {
  const lines = ["📝 <b>Kendime Notlar Hatırlatmaları</b>"];

  if (dueNotes === null || dueNotes === undefined) {
    lines.push(
      "<i>Kendime Notlar verisi alınamadı (aşağıdaki sistem notuna bak).</i>"
    );
    return lines.join("\n");
  }

  if (dueNotes.length === 0) {
    lines.push("<i>Bugün için hatırlatma zamanı gelen not yok.</i>");
    return lines.join("\n");
  }

  for (let i = 0; i < dueNotes.length; i++) {
    const note = dueNotes[i];
    const typeBadge = note.type ? "[" + escapeHtml(note.type) + "] " : "";
    const datePart = note.remindDate
      ? " <i>(" + escapeHtml(formatTurkishShortDate_(note.remindDate)) + ")</i>"
      : "";
    lines.push("• " + typeBadge + escapeHtml(note.title) + datePart);
  }

  return lines.join("\n");
}

/**
 * Formats the diagnostic footer when one or more data sources failed.
 *
 * @param {Array<string>} errors
 * @return {string}
 */
function formatErrorFooter_(errors) {
  const lines = ["⚠️ <b>Sistem Notu</b>"];
  for (let i = 0; i < errors.length; i++) {
    lines.push("• " + escapeHtml(errors[i]));
  }
  return lines.join("\n");
}

/**
 * Builds the complete Turkish Telegram HTML morning briefing message.
 *
 * @param {{
 *   dateLabel: string,
 *   todayIso?: string,
 *   events: Array<Object>|null,
 *   tasksSummary: Object|null,
 *   dueNotes: Array<Object>|null,
 *   linearEnabled?: boolean,
 *   linearIssues?: Array<Object>|null,
 *   errors?: Array<string>
 * }} payload
 * @return {string}
 */
function formatMorningBriefing(payload) {
  const data = payload || {};
  const dateLabel = data.dateLabel || "";
  const errors = Array.isArray(data.errors) ? data.errors.filter(Boolean) : [];
  const showLinear =
    Boolean(data.linearEnabled) || Array.isArray(data.linearIssues);

  const sections = [
    "☀️ <b>Günaydın!</b>\n<i>" + escapeHtml(dateLabel) + "</i>",
    formatCalendarSection_(data.events),
    formatPriorityTasksSection_(data.tasksSummary),
    formatWeeklyGoalsSection_(data.tasksSummary),
  ];

  if (showLinear) {
    sections.push(formatLinearIssuesSection_(data.linearIssues, data.todayIso));
  }

  sections.push(formatDueNotesSection_(data.dueNotes));

  if (errors.length > 0) {
    sections.push(formatErrorFooter_(errors));
  }

  return sections.join("\n\n");
}

/**
 * Builds the Sunday 20:00 TRT Turkish reminder to start the AI-driven weekly
 * review in Antigravity (Jarvis scans everything and asks only decision prompts).
 *
 * @param {string} dateLabel Formatted Turkish date label.
 * @return {string}
 */
function formatWeeklyReviewPrompt(dateLabel) {
  const lines = [
    "🌙 <b>Haftalık Kapanış Hatırlatması</b>",
    "<i>" + escapeHtml(dateLabel || "") + "</i>",
    "",
    "Haftalık kapanış için Antigravity'yi açıp <code>haftalık kapanış</code> yazman yeterli.",
    "",
    "Jarvis; açık görevlerini, bekleyen <code>Kendime Notlar</code> kayıtlarını, gelecek hafta takvimini ve <code>2. Now</code> güncelliğini kendi tarayıp sana yalnızca kısa karar soruları sunacak; onayladıklarını Notion ve Google Drive'a kendi işleyecek.",
  ];

  return lines.join("\n");
}
