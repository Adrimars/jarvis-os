/**
 * Jarvis OS — Read-Only Gmail Classifier & Deduplication Client
 *
 * Searches recent unread threads via GmailApp.search (capped at 30 threads for
 * quota safety), classifies urgent emails by VIP sender, urgent keywords, and
 * starred/important flags, excludes bulk newsletters/promotions/social threads,
 * and deduplicates alerted message IDs via a bounded PropertiesService ring buffer.
 * Strictly read-only on Gmail: never marks read, archives, labels, or sends.
 */

const GMAIL_DEFAULT_SEARCH_QUERY_ =
  "is:unread newer_than:1d -category:promotions -category:social";
const GMAIL_MAX_THREADS_ = 30;
const GMAIL_SNIPPET_SCAN_LENGTH_ = 500;
const GMAIL_DISPLAY_SNIPPET_LENGTH_ = 160;
const ALERTED_GMAIL_IDS_KEY_ = "ALERTED_GMAIL_IDS";
const MAX_ALERTED_GMAIL_IDS_ = 100;

const EXCLUDED_GMAIL_LABELS_ = {
  "category:promotions": true,
  "category:social": true,
  category_promotions: true,
  category_social: true,
  promotions: true,
  social: true,
};

const EXACT_BOUNDARY_KEYWORDS_ = {
  exam: "exams?",
};

/**
 * Safely reads a header value from a GmailMessage.
 *
 * @param {Object} message
 * @param {string} headerName
 * @return {string}
 */
function safeGetGmailHeader_(message, headerName) {
  if (!message || typeof message.getHeader !== "function") {
    return "";
  }
  const value = message.getHeader(headerName);
  return value ? String(value).trim() : "";
}

/**
 * Collapses whitespace in plain-text email content.
 *
 * @param {*} rawText
 * @return {string}
 */
function collapseWhitespace_(rawText) {
  if (rawText === undefined || rawText === null) {
    return "";
  }
  return String(rawText).replace(/\s+/g, " ").trim();
}

/**
 * Truncates text cleanly for display snippets.
 *
 * @param {string} text
 * @param {number} maxLength
 * @return {string}
 */
function truncateSnippet_(text, maxLength) {
  if (!text || text.length <= maxLength) {
    return text || "";
  }
  return text.slice(0, Math.max(0, maxLength - 3)).trim() + "...";
}

/**
 * Escapes special RegExp characters in a literal token.
 *
 * @param {string} literal
 * @return {string}
 */
function escapeRegExp_(literal) {
  return String(literal).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extracts normalized display name, email address, and domain from a From header.
 *
 * @param {string} rawFrom
 * @return {{raw: string, name: string, email: string, domain: string}}
 */
function parseGmailSender_(rawFrom) {
  const raw = collapseWhitespace_(rawFrom);
  if (!raw) {
    return { raw: "", name: "", email: "", domain: "" };
  }

  let email = "";
  let name = "";

  const angleMatch = raw.match(/^(.*?)<\s*([^<>\s@]+@[^<>\s@]+)\s*>/);
  if (angleMatch) {
    name = angleMatch[1].replace(/^["']+|["']+$/g, "").trim();
    email = normalizeMatchText_(angleMatch[2]);
  } else {
    const emailMatch = raw.match(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/);
    if (emailMatch) {
      email = normalizeMatchText_(emailMatch[1]);
      name = raw.replace(emailMatch[1], "").replace(/^["'<]+|["'>]+$/g, "").trim();
    } else {
      name = raw;
    }
  }

  const atIndex = email.indexOf("@");
  const domain = atIndex !== -1 ? email.slice(atIndex + 1) : "";

  return {
    raw: raw,
    name: name,
    email: email,
    domain: domain,
  };
}

/**
 * Returns true if a sender matches any private VIP email or domain rule.
 *
 * @param {{raw: string, name: string, email: string, domain: string}} sender
 * @param {string[]} vipRules
 * @return {boolean}
 */
function matchesVipSender_(sender, vipRules) {
  if (!Array.isArray(vipRules) || vipRules.length === 0) {
    return false;
  }
  if (!sender.email && !sender.domain) {
    return false;
  }

  for (let i = 0; i < vipRules.length; i++) {
    const rule = normalizeMatchText_(vipRules[i]);
    if (!rule) {
      continue;
    }
    if (rule.indexOf("@") !== -1) {
      if (rule.charAt(0) === "@") {
        const domainRule = rule.slice(1);
        if (
          domainRule &&
          sender.domain &&
          (sender.domain === domainRule ||
            sender.domain.endsWith("." + domainRule))
        ) {
          return true;
        }
      } else if (sender.email === rule) {
        return true;
      }
    } else if (
      sender.domain &&
      (sender.domain === rule || sender.domain.endsWith("." + rule))
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Normalizes text for keyword matching, folding Turkish diacritics and dotless
 * "ı" to ASCII so ALL-CAPS ("SINAV") and ASCII ("Mulakat") emails match Turkish
 * keywords ("sınav", "mülakat").
 *
 * @param {string} value
 * @return {string}
 */
function foldForKeywordMatch_(value) {
  if (typeof foldTurkishAscii_ === "function") {
    return foldTurkishAscii_(value);
  }
  return normalizeMatchText_(value).replace(/\u0131/g, "i");
}

/**
 * Checks whether a single normalized keyword appears in folded text while
 * avoiding partial-word false positives (e.g. "facilitate" != "acil",
 * "example" != "exam").
 *
 * @param {string} foldedText
 * @param {string} foldedKeyword
 * @return {boolean}
 */
function matchesSingleKeyword_(foldedText, foldedKeyword) {
  if (!foldedText || !foldedKeyword) {
    return false;
  }

  const exactPattern = EXACT_BOUNDARY_KEYWORDS_[foldedKeyword];
  let corePattern;
  let requireTrailingBoundary = foldedKeyword.length < 4;

  if (exactPattern) {
    corePattern = exactPattern;
    requireTrailingBoundary = true;
  } else {
    corePattern = escapeRegExp_(foldedKeyword);
  }

  const pattern =
    "(?:^|[^\\p{L}\\p{N}])" +
    corePattern +
    (requireTrailingBoundary ? "(?:$|[^\\p{L}\\p{N}])" : "");

  return new RegExp(pattern, "u").test(foldedText);
}

/**
 * Returns matched urgent keywords from subject and snippet text.
 *
 * @param {string} subject
 * @param {string} scanSnippet
 * @param {string[]} keywords
 * @return {string[]}
 */
function findMatchingUrgentKeywords_(subject, scanSnippet, keywords) {
  if (!Array.isArray(keywords) || keywords.length === 0) {
    return [];
  }
  const foldedText = foldForKeywordMatch_(
    (subject || "") + " " + (scanSnippet || "")
  );
  if (!foldedText) {
    return [];
  }

  const matched = [];
  for (let i = 0; i < keywords.length; i++) {
    const keyword = normalizeMatchText_(keywords[i]);
    const foldedKeyword = foldForKeywordMatch_(keyword);
    if (foldedKeyword && matchesSingleKeyword_(foldedText, foldedKeyword)) {
      matched.push(keyword);
    }
  }
  return matched;
}

/**
 * Returns true if the message carries a List-Unsubscribe header (typical of
 * bulk newsletters, though some ATS/university portals also emit it).
 *
 * @param {Object} message
 * @return {boolean}
 */
function hasListUnsubscribe_(message) {
  return Boolean(safeGetGmailHeader_(message, "List-Unsubscribe"));
}

/**
 * Returns true if a thread/message is categorized under Gmail Promotions or Social.
 *
 * @param {Object} thread
 * @param {Object} message
 * @return {boolean}
 */
function isPromoOrSocialGmail_(thread, message) {
  const gmailLabelsHeader = normalizeMatchText_(
    safeGetGmailHeader_(message, "X-Gmail-Labels")
  );
  if (
    gmailLabelsHeader.indexOf("promotions") !== -1 ||
    gmailLabelsHeader.indexOf("social") !== -1
  ) {
    return true;
  }

  if (thread && typeof thread.getLabels === "function") {
    const labels = thread.getLabels() || [];
    for (let i = 0; i < labels.length; i++) {
      const rawName =
        typeof labels[i] === "string"
          ? labels[i]
          : labels[i] && typeof labels[i].getName === "function"
          ? labels[i].getName()
          : "";
      const normalizedLabel = normalizeMatchText_(rawName);
      if (EXCLUDED_GMAIL_LABELS_[normalizedLabel]) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Determines whether a thread/message belongs to bulk newsletters, promotions,
 * or social categories.
 *
 * @param {Object} thread
 * @param {Object} message
 * @return {boolean}
 */
function isBulkOrExcludedGmail_(thread, message) {
  return hasListUnsubscribe_(message) || isPromoOrSocialGmail_(thread, message);
}

/**
 * Picks the representative unread message in a thread (or falls back when a
 * test stub does not implement isUnread()). Returns null if the thread has no
 * unread messages.
 *
 * @param {Object} thread
 * @return {Object|null}
 */
function getLatestUnreadMessage_(thread) {
  if (!thread || typeof thread.getMessages !== "function") {
    return null;
  }
  const messages = thread.getMessages() || [];
  if (messages.length === 0) {
    return null;
  }

  let hasExplicitUnreadCheck = false;
  let latestUnread = null;

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (!msg) {
      continue;
    }
    if (typeof msg.isUnread === "function") {
      hasExplicitUnreadCheck = true;
      if (msg.isUnread()) {
        latestUnread = msg;
      }
    } else if (!hasExplicitUnreadCheck) {
      latestUnread = msg;
    }
  }

  return latestUnread;
}

/**
 * Formats a Date into "dd.MM HH:mm" in Europe/Istanbul (TRT).
 *
 * @param {Date} date
 * @param {string} timeZone
 * @return {{dateIso: string, timeLabelTrt: string, timestampMs: number}}
 */
function formatGmailTimestampTrt_(date, timeZone) {
  if (!(date instanceof Date) || isNaN(date.getTime())) {
    return { dateIso: "", timeLabelTrt: "", timestampMs: 0 };
  }
  const tz = timeZone || TRT_TIMEZONE;
  const iso = Utilities.formatDate(date, tz, "yyyy-MM-dd");
  const time = Utilities.formatDate(date, tz, "HH:mm");
  return {
    dateIso: date.toISOString(),
    timeLabelTrt: iso.slice(8, 10) + "." + iso.slice(5, 7) + " " + time,
    timestampMs: date.getTime(),
  };
}

/**
 * Searches recent unread Gmail threads and returns normalized urgent emails
 * sorted newest-first. Strictly read-only.
 *
 * @param {Object} config Loaded configuration from loadConfig().
 * @param {Object=} options Optional overrides ({ query, maxThreads }).
 * @return {Array<{
 *   id: string,
 *   threadId: string,
 *   from: string,
 *   senderName: string,
 *   senderEmail: string,
 *   subject: string,
 *   snippet: string,
 *   dateIso: string,
 *   timeLabelTrt: string,
 *   timestampMs: number,
 *   isStarred: boolean,
 *   isImportant: boolean,
 *   reasons: string[],
 *   permalink: string
 * }>}
 */
function fetchUrgentEmails(config, options) {
  const opts = options || {};
  const query =
    typeof opts.query === "string" && opts.query.trim()
      ? opts.query.trim()
      : GMAIL_DEFAULT_SEARCH_QUERY_;
  const requestedMax =
    typeof opts.maxThreads === "number" &&
    isFinite(opts.maxThreads) &&
    opts.maxThreads > 0
      ? Math.floor(opts.maxThreads)
      : GMAIL_MAX_THREADS_;
  const maxThreads = Math.min(requestedMax, GMAIL_MAX_THREADS_);

  const threads = GmailApp.search(query, 0, maxThreads) || [];
  const cappedThreads = threads.slice(0, maxThreads);

  const vipSenders =
    config && Array.isArray(config.gmailAlertSenders)
      ? config.gmailAlertSenders
      : [];
  const urgentKeywords =
    config && Array.isArray(config.gmailAlertKeywords)
      ? config.gmailAlertKeywords
      : DEFAULT_GMAIL_ALERT_KEYWORDS_;
  const includeImportant = Boolean(
    config && config.gmailAlertIncludeImportant
  );
  const timeZone = (config && config.timeZone) || TRT_TIMEZONE;

  const urgentEmails = [];

  for (let i = 0; i < cappedThreads.length; i++) {
    const thread = cappedThreads[i];
    const message = getLatestUnreadMessage_(thread);
    if (!message) {
      continue;
    }

    const rawFrom =
      typeof message.getFrom === "function" ? message.getFrom() : "";
    const sender = parseGmailSender_(rawFrom);
    const isVip = matchesVipSender_(sender, vipSenders);
    const isStarred = Boolean(
      (typeof message.isStarred === "function" && message.isStarred()) ||
        (thread &&
          typeof thread.hasStarredMessages === "function" &&
          thread.hasStarredMessages())
    );

    // VIP senders and starred messages bypass List-Unsubscribe / bulk filters so
    // ATS recruiting portals and university announcements are never silently dropped.
    if (!isVip && !isStarred && isBulkOrExcludedGmail_(thread, message)) {
      continue;
    }

    const subject = collapseWhitespace_(
      typeof message.getSubject === "function" ? message.getSubject() : ""
    );
    const plainBody = collapseWhitespace_(
      typeof message.getPlainBody === "function" ? message.getPlainBody() : ""
    );
    const scanSnippet = plainBody.slice(0, GMAIL_SNIPPET_SCAN_LENGTH_);

    const isImportant = Boolean(
      thread &&
        typeof thread.isImportant === "function" &&
        thread.isImportant()
    );

    const reasons = [];
    if (isVip) {
      reasons.push("vip");
    }

    const matchedKeywords = findMatchingUrgentKeywords_(
      subject,
      scanSnippet,
      urgentKeywords
    );
    for (let k = 0; k < matchedKeywords.length; k++) {
      reasons.push("keyword:" + matchedKeywords[k]);
    }

    if (isStarred) {
      reasons.push("starred");
    }
    if (includeImportant && isImportant) {
      reasons.push("important");
    }

    if (reasons.length === 0) {
      continue;
    }

    const threadId =
      thread && typeof thread.getId === "function"
        ? String(thread.getId() || "")
        : "";
    const messageId =
      typeof message.getId === "function"
        ? String(message.getId() || "")
        : "";
    const resolvedId = messageId || (threadId ? threadId + ":unread" : "");
    if (!resolvedId) {
      continue;
    }

    const rawDate =
      typeof message.getDate === "function"
        ? message.getDate()
        : thread && typeof thread.getLastMessageDate === "function"
        ? thread.getLastMessageDate()
        : null;
    const timestamp = formatGmailTimestampTrt_(rawDate, timeZone);

    urgentEmails.push({
      id: resolvedId,
      threadId: threadId,
      from: sender.raw,
      senderName: sender.name || sender.email || sender.raw || "Bilinmeyen Gönderen",
      senderEmail: sender.email,
      subject: subject || "(Konu Yok)",
      snippet: truncateSnippet_(plainBody, GMAIL_DISPLAY_SNIPPET_LENGTH_),
      dateIso: timestamp.dateIso,
      timeLabelTrt: timestamp.timeLabelTrt,
      timestampMs: timestamp.timestampMs,
      isStarred: isStarred,
      isImportant: isImportant,
      reasons: reasons,
      permalink:
        thread && typeof thread.getPermalink === "function"
          ? String(thread.getPermalink() || "")
          : "",
    });
  }

  urgentEmails.sort(function (a, b) {
    return b.timestampMs - a.timestampMs;
  });

  return urgentEmails;
}

/**
 * Reads the persisted ALERTED_GMAIL_IDS ring buffer from ScriptProperties.
 *
 * @param {Object} scriptProps
 * @return {string[]}
 */
function readAlertedGmailIds_(scriptProps) {
  if (!scriptProps) {
    return [];
  }
  const raw =
    typeof scriptProps.getProperty === "function"
      ? scriptProps.getProperty(ALERTED_GMAIL_IDS_KEY_)
      : typeof scriptProps.getProperties === "function"
      ? (scriptProps.getProperties() || {})[ALERTED_GMAIL_IDS_KEY_]
      : "";
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const clean = [];
    const seen = {};
    for (let i = 0; i < parsed.length; i++) {
      const id = parsed[i] ? String(parsed[i]).trim() : "";
      if (id && !seen[id]) {
        seen[id] = true;
        clean.push(id);
      }
    }
    return clean.length > MAX_ALERTED_GMAIL_IDS_
      ? clean.slice(clean.length - MAX_ALERTED_GMAIL_IDS_)
      : clean;
  } catch (err) {
    return [];
  }
}

/**
 * Returns urgent emails whose message IDs have not yet been recorded in
 * ALERTED_GMAIL_IDS without mutating PropertiesService (safe to commit only
 * after Telegram delivery succeeds).
 *
 * @param {Array<{id: string}>} emails
 * @return {Array<{id: string}>}
 */
function findUnalertedEmails(emails) {
  if (!Array.isArray(emails) || emails.length === 0) {
    return [];
  }

  const scriptProps = PropertiesService.getScriptProperties();
  const alertedIds = readAlertedGmailIds_(scriptProps);
  const seen = {};
  for (let i = 0; i < alertedIds.length; i++) {
    seen[alertedIds[i]] = true;
  }

  const unalerted = [];
  for (let i = 0; i < emails.length; i++) {
    const email = emails[i];
    const id = email && email.id ? String(email.id).trim() : "";
    if (!id || seen[id]) {
      continue;
    }
    seen[id] = true;
    unalerted.push(email);
  }

  return unalerted;
}

/**
 * Persists alerted email IDs into the bounded ALERTED_GMAIL_IDS ring buffer
 * (max 100 entries) inside ScriptProperties.
 *
 * @param {Array<{id: string}>} emails
 * @return {string[]} Updated ring buffer.
 */
function recordAlertedEmails(emails) {
  const scriptProps = PropertiesService.getScriptProperties();
  const alertedIds = readAlertedGmailIds_(scriptProps);
  if (!Array.isArray(emails) || emails.length === 0) {
    return alertedIds;
  }

  const seen = {};
  for (let i = 0; i < alertedIds.length; i++) {
    seen[alertedIds[i]] = true;
  }

  const nextIds = alertedIds.slice();
  let added = 0;
  for (let i = 0; i < emails.length; i++) {
    const email = emails[i];
    const id = email && email.id ? String(email.id).trim() : "";
    if (!id || seen[id]) {
      continue;
    }
    seen[id] = true;
    nextIds.push(id);
    added++;
  }

  const bounded =
    nextIds.length > MAX_ALERTED_GMAIL_IDS_
      ? nextIds.slice(nextIds.length - MAX_ALERTED_GMAIL_IDS_)
      : nextIds;

  if (added > 0 && scriptProps && typeof scriptProps.setProperty === "function") {
    scriptProps.setProperty(ALERTED_GMAIL_IDS_KEY_, JSON.stringify(bounded));
  }

  return bounded;
}

/**
 * Filters out urgent emails whose message IDs were already alerted, and
 * persists new IDs in a bounded ring buffer (ALERTED_GMAIL_IDS, max 100 entries)
 * inside PropertiesService so urgent emails never fire duplicate alerts.
 *
 * @param {Array<{id: string}>} emails
 * @return {Array<{id: string}>}
 */
function filterUnalertedEmails(emails) {
  const unalerted = findUnalertedEmails(emails);
  if (unalerted.length > 0) {
    recordAlertedEmails(unalerted);
  }
  return unalerted;
}
