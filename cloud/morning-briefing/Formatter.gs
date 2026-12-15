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

  const allWeeklyOpen = Array.isArray(tasksSummary.weeklyOpen)
    ? tasksSummary.weeklyOpen
    : [];

  if (allWeeklyOpen.length === 0) {
    lines.push("<i>Bu hafta için açık hedef yok.</i>");
    return lines.join("\n");
  }

  const priorityTasks = Array.isArray(tasksSummary.priorityTasks)
    ? tasksSummary.priorityTasks
    : [].concat(tasksSummary.overdue || [], tasksSummary.dueToday || []);
  const shownIds = {};
  for (let i = 0; i < priorityTasks.length; i++) {
    const id = priorityTasks[i] && priorityTasks[i].id ? String(priorityTasks[i].id) : "";
    if (id) {
      shownIds[id] = true;
    }
  }

  const weeklyOpen = [];
  for (let i = 0; i < allWeeklyOpen.length; i++) {
    const task = allWeeklyOpen[i];
    const id = task && task.id ? String(task.id) : "";
    if (id && shownIds[id]) {
      continue;
    }
    weeklyOpen.push(task);
  }

  if (weeklyOpen.length === 0) {
    lines.push(
      "<i>Bu haftanın açık hedefleri yukarıdaki öncelikli görevlerde listelendi.</i>"
    );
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
  const badges = [];
  if (issue.isOverdue) {
    badges.push("<b>[Gecikmiş]</b>");
  }
  const priorityLabel = issue.priorityLabel
    ? String(issue.priorityLabel).trim()
    : "";
  if (priorityLabel && priorityLabel.toLowerCase() !== "no priority") {
    badges.push("[" + escapeHtml(priorityLabel) + "]");
  }
  const badgePrefix = badges.length > 0 ? badges.join(" ") + " " : "";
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

  return "• " + badgePrefix + identifierPart + escapeHtml(issue.title) + suffix;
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
 * Formats a single urgent Gmail message block (sender, subject, TRT timestamp,
 * match badges, and short snippet) for Telegram HTML alerts and briefings.
 *
 * @param {Object} email
 * @return {string}
 */
function formatUrgentEmailLine_(email) {
  const safeUrl = sanitizeHttpUrl_(email.permalink);
  const subjectText = escapeHtml(email.subject || "(Konu Yok)");
  const subjectPart = safeUrl
    ? '<a href="' + safeUrl + '"><b>' + subjectText + "</b></a>"
    : "<b>" + subjectText + "</b>";

  let senderLabel = escapeHtml(
    email.senderName || email.senderEmail || email.from || "Bilinmeyen Gönderen"
  );
  if (
    email.senderName &&
    email.senderEmail &&
    email.senderName.toLowerCase() !== email.senderEmail.toLowerCase()
  ) {
    senderLabel += " (" + escapeHtml(email.senderEmail) + ")";
  }

  const meta = ["👤 " + senderLabel];
  if (email.timeLabelTrt) {
    meta.push("🕒 " + escapeHtml(email.timeLabelTrt) + " TRT");
  }

  if (Array.isArray(email.reasons) && email.reasons.length > 0) {
    const badges = [];
    for (let i = 0; i < email.reasons.length; i++) {
      const reason = String(email.reasons[i]);
      if (reason === "vip") {
        badges.push("VIP");
      } else if (reason === "starred") {
        badges.push("Yıldızlı");
      } else if (reason === "important") {
        badges.push("Önemli");
      } else if (reason.indexOf("keyword:") === 0) {
        badges.push(reason.slice(8));
      } else {
        badges.push(reason);
      }
    }
    if (badges.length > 0) {
      meta.push("[" + escapeHtml(badges.join(", ")) + "]");
    }
  }

  const lines = ["• " + subjectPart, "  " + meta.join(" · ")];
  if (email.snippet) {
    lines.push("  <i>" + escapeHtml(email.snippet) + "</i>");
  }

  return lines.join("\n");
}

/**
 * Formats an instant Turkish Telegram HTML alert for newly detected urgent emails.
 *
 * @param {Array<Object>} emails
 * @return {string}
 */
function formatUrgentEmailAlert(emails) {
  if (!Array.isArray(emails) || emails.length === 0) {
    return "";
  }

  const header =
    emails.length === 1
      ? "🚨 <b>Acil E-posta Uyarısı</b>"
      : "🚨 <b>Acil E-posta Uyarısı (" + emails.length + ")</b>";

  const blocks = [header];
  for (let i = 0; i < emails.length; i++) {
    blocks.push(formatUrgentEmailLine_(emails[i]));
  }

  return blocks.join("\n\n");
}

/**
 * Formats the unread urgent Gmail summary section for the morning briefing.
 *
 * @param {Array<Object>|null} urgentEmails
 * @return {string}
 */
function formatUrgentEmailsSection_(urgentEmails) {
  const lines = ["📩 <b>Okunmamış Acil E-postalar</b>"];

  if (urgentEmails === null || urgentEmails === undefined) {
    lines.push("<i>Gmail verisi alınamadı (aşağıdaki sistem notuna bak).</i>");
    return lines.join("\n");
  }

  if (urgentEmails.length === 0) {
    lines.push("<i>Son 24 saatte okunmamış acil e-posta yok.</i>");
    return lines.join("\n");
  }

  for (let i = 0; i < urgentEmails.length; i++) {
    lines.push(formatUrgentEmailLine_(urgentEmails[i]));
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
 *   gmailEnabled?: boolean,
 *   urgentEmails?: Array<Object>|null,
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
  const showGmail =
    Boolean(data.gmailEnabled) || Array.isArray(data.urgentEmails);

  const sections = [
    "☀️ <b>Günaydın!</b>\n<i>" + escapeHtml(dateLabel) + "</i>",
    formatCalendarSection_(data.events),
    formatPriorityTasksSection_(data.tasksSummary),
    formatWeeklyGoalsSection_(data.tasksSummary),
  ];

  if (showLinear) {
    sections.push(formatLinearIssuesSection_(data.linearIssues, data.todayIso));
  }

  if (showGmail) {
    sections.push(formatUrgentEmailsSection_(data.urgentEmails));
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

const NEWS_CATEGORY_EMOJI_ = {
  "Teknoloji & AI": "🤖",
  Ekonomi: "💹",
  "Türkiye Gündemi": "🇹🇷",
  "Dünya Siyaseti": "🌍",
  Bilim: "🔬",
};

/**
 * Formats a single news digest category section with clickable source links.
 *
 * @param {{name: string, items: Array<Object>}} category
 * @return {string}
 */
function formatNewsCategorySection_(category) {
  const name = category && category.name ? String(category.name) : "Haberler";
  const emoji = NEWS_CATEGORY_EMOJI_[name] || "📰";
  const lines = [emoji + " <b>" + escapeHtml(name) + "</b>"];
  const items = category && Array.isArray(category.items) ? category.items : [];

  if (items.length === 0) {
    lines.push("<i>Bu kategoride son 7 gün için haber bulunamadı.</i>");
    return lines.join("\n");
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i] || {};
    const safeUrl = sanitizeHttpUrl_(item.url);
    const escapedTitle = escapeHtml(item.title || "(Başlıksız)");
    const headlineHtml = safeUrl
      ? '<a href="' + safeUrl + '"><b>' + escapedTitle + "</b></a>"
      : "<b>" + escapedTitle + "</b>";
    const sourceSuffix = item.source
      ? " <i>(" + escapeHtml(item.source) + ")</i>"
      : "";
    lines.push("• " + headlineHtml + sourceSuffix);
  }

  return lines.join("\n");
}

/**
 * Builds the Saturday 10:00 TRT Turkish 5-category weekend news digest in
 * Telegram HTML format, compatible with 4000-character message chunking.
 *
 * @param {{
 *   dateLabel: string,
 *   categories: Array<{name: string, items: Array<Object>}>,
 *   errors?: Array<string>
 * }} payload
 * @return {string}
 */
function formatWeekendNewsDigest(payload) {
  const data = payload || {};
  const dateLabel = data.dateLabel || "";
  const categories = Array.isArray(data.categories) ? data.categories : [];
  const errors = Array.isArray(data.errors) ? data.errors.filter(Boolean) : [];

  const sections = [
    "🗞️ <b>Hafta Sonu Haber Özeti</b>\n<i>" + escapeHtml(dateLabel) + "</i>",
  ];

  if (categories.length === 0) {
    sections.push("<i>Gösterilecek haber kategorisi bulunamadı.</i>");
  } else {
    for (let i = 0; i < categories.length; i++) {
      sections.push(formatNewsCategorySection_(categories[i]));
    }
  }

  if (errors.length > 0) {
    sections.push(formatErrorFooter_(errors));
  }

  return sections.join("\n\n");
}
