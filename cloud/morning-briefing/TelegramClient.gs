/**
 * Jarvis OS — Telegram Bot Delivery Client
 *
 * Chunks long HTML briefings safely along newline boundaries (staying under
 * Telegram's 4096-character message limit) and delivers them via Bot API.
 */

const TELEGRAM_API_BASE_URL_ = "https://api.telegram.org";
const TELEGRAM_DEFAULT_MAX_LENGTH_ = 4000;

/**
 * Tracks unclosed Telegram HTML tags in a text fragment.
 *
 * @param {string} fragment
 * @return {Array<{name: string, openTag: string}>}
 */
function collectOpenHtmlTags_(fragment) {
  const stack = [];
  const tagRegex = /<(\/?)([a-zA-Z0-9]+)(?:\s[^>]*)?>/g;
  let match;

  while ((match = tagRegex.exec(fragment)) !== null) {
    const isClosing = match[1] === "/";
    const tagName = match[2].toLowerCase();
    if (!isClosing) {
      stack.push({ name: tagName, openTag: match[0] });
    } else {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].name === tagName) {
          stack.splice(i, 1);
          break;
        }
      }
    }
  }

  return stack;
}

/**
 * Builds closing tags in reverse order for an open tag stack.
 *
 * @param {Array<{name: string, openTag: string}>} stack
 * @return {string}
 */
function buildClosingHtmlTags_(stack) {
  let out = "";
  for (let i = stack.length - 1; i >= 0; i--) {
    out += "</" + stack[i].name + ">";
  }
  return out;
}

/**
 * Builds reopening tags in original nesting order for an open tag stack.
 *
 * @param {Array<{name: string, openTag: string}>} stack
 * @return {string}
 */
function buildOpeningHtmlTags_(stack) {
  let out = "";
  for (let i = 0; i < stack.length; i++) {
    out += stack[i].openTag;
  }
  return out;
}

/**
 * Computes a safe split index <= targetMax that avoids breaking inside an HTML
 * tag (<...>) or entity (&...;).
 *
 * @param {string} text
 * @param {number} targetMax
 * @param {number} minIndex
 * @return {number}
 */
function findSafeHtmlCutIndex_(text, targetMax, minIndex) {
  let cut = text.lastIndexOf(" ", targetMax);
  if (cut <= minIndex) {
    cut = targetMax;
  }

  const candidate = text.slice(0, cut);
  const lastOpenTag = candidate.lastIndexOf("<");
  const lastCloseTag = candidate.lastIndexOf(">");
  if (lastOpenTag > lastCloseTag && lastOpenTag > minIndex) {
    cut = lastOpenTag;
  } else {
    const lastAmp = candidate.lastIndexOf("&");
    const lastSemi = candidate.lastIndexOf(";");
    if (lastAmp > lastSemi && lastAmp > minIndex && cut - lastAmp <= 10) {
      cut = lastAmp;
    }
  }

  if (cut <= minIndex) {
    cut = Math.min(text.length, Math.max(targetMax, minIndex + 1));
  }
  return cut;
}

/**
 * Splits an oversized single line into pieces of at most maxLength characters,
 * preferring whitespace boundaries, avoiding breaks inside HTML tags/entities,
 * and closing/reopening active inline HTML tags across chunk boundaries.
 *
 * @param {string} line
 * @param {number} maxLength
 * @return {Array<string>}
 */
function splitOversizedLine_(line, maxLength) {
  const pieces = [];
  let remaining = line;
  let reopenPrefixLength = 0;

  while (remaining.length > maxLength) {
    let targetMax = maxLength;
    let cut = findSafeHtmlCutIndex_(remaining, targetMax, reopenPrefixLength);
    let candidate = remaining.slice(0, cut);
    let openTags = collectOpenHtmlTags_(candidate);
    let closingSuffix = buildClosingHtmlTags_(openTags);

    for (let attempt = 0; attempt < 3; attempt++) {
      if (candidate.length + closingSuffix.length <= maxLength) {
        break;
      }
      targetMax = maxLength - closingSuffix.length;
      if (targetMax <= reopenPrefixLength) {
        break;
      }
      cut = findSafeHtmlCutIndex_(remaining, targetMax, reopenPrefixLength);
      candidate = remaining.slice(0, cut);
      openTags = collectOpenHtmlTags_(candidate);
      closingSuffix = buildClosingHtmlTags_(openTags);
    }

    const piece = candidate.trimEnd() + closingSuffix;
    if (piece.length > 0) {
      pieces.push(piece);
    }

    const tail = remaining.slice(cut).trimStart();
    if (!tail || tail === closingSuffix) {
      remaining = "";
      break;
    }

    const reopenPrefix = buildOpeningHtmlTags_(openTags);
    reopenPrefixLength = reopenPrefix.length;
    remaining = reopenPrefix + tail;

    // Guard against pathological tiny maxLength smaller than open tag prefix.
    if (reopenPrefixLength >= maxLength) {
      pieces.push(remaining);
      remaining = "";
      break;
    }
  }

  if (remaining.length > 0) {
    pieces.push(remaining);
  }

  return pieces;
}

/**
 * Splits a Telegram HTML message cleanly along newline boundaries so no chunk
 * exceeds maxLength (default 4000, safely under Telegram's 4096-char limit).
 *
 * @param {string} htmlText Message body in Telegram HTML format.
 * @param {number=} maxLength Maximum characters per chunk (default 4000).
 * @return {Array<string>} Ordered non-empty message chunks.
 */
function chunkTelegramMessage(htmlText, maxLength) {
  const limit =
    typeof maxLength === "number" && maxLength > 0
      ? Math.floor(maxLength)
      : TELEGRAM_DEFAULT_MAX_LENGTH_;

  if (htmlText === null || htmlText === undefined) {
    return [];
  }

  const normalized = String(htmlText).trim();
  if (!normalized) {
    return [];
  }

  if (normalized.length <= limit) {
    return [normalized];
  }

  const lines = normalized.split("\n");
  const chunks = [];
  let current = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.length > limit) {
      if (current.trim().length > 0) {
        chunks.push(current.trim());
      }
      current = "";
      const pieces = splitOversizedLine_(line, limit);
      for (let p = 0; p < pieces.length; p++) {
        chunks.push(pieces[p]);
      }
      continue;
    }

    if (current.length === 0) {
      current = line;
    } else if (current.length + 1 + line.length <= limit) {
      current += "\n" + line;
    } else {
      if (current.trim().length > 0) {
        chunks.push(current.trim());
      }
      current = line;
    }
  }

  if (current.trim().length > 0) {
    chunks.push(current.trim());
  }

  return chunks;
}

/**
 * Strips the Telegram Bot API token from any error string or URL so credentials
 * never leak to Stackdriver logs, trigger failure emails, or Telegram footers.
 *
 * @param {*} rawText
 * @param {string=} token
 * @return {string}
 */
function redactTelegramBotToken_(rawText, token) {
  let sanitized = String(rawText || "");
  if (token) {
    sanitized = sanitized.split(token).join("[REDACTED]");
  }
  return sanitized.replace(/\/bot[^/\s]+/gi, "/bot[REDACTED]");
}

/**
 * Extracts a safe error description from a Telegram Bot API response body.
 *
 * @param {string} rawBody
 * @return {string}
 */
function extractTelegramErrorDetail_(rawBody) {
  try {
    const parsed = JSON.parse(rawBody);
    if (parsed && parsed.description) {
      return String(parsed.description);
    }
  } catch (e) {
    // Fall through to truncated raw body.
  }
  const snippet = String(rawBody || "Empty response body").trim();
  return snippet.length > 200 ? snippet.slice(0, 200) + "..." : snippet;
}

/**
 * Sends a Telegram HTML message to the configured private chat, chunking
 * sequentially if the message exceeds 4000 characters.
 *
 * @param {Object} config Loaded configuration from loadConfig().
 * @param {string} htmlText Message body in Telegram HTML format.
 * @return {{chunksSent: number}}
 */
function sendTelegramMessage(config, htmlText) {
  if (!config || !config.telegramBotToken || !config.telegramChatId) {
    throw new Error("Missing Telegram bot token or chat ID in configuration.");
  }

  const chunks = chunkTelegramMessage(htmlText, TELEGRAM_DEFAULT_MAX_LENGTH_);
  if (chunks.length === 0) {
    throw new Error("Cannot send an empty Telegram message.");
  }

  const token = String(config.telegramBotToken).trim();
  const url = TELEGRAM_API_BASE_URL_ + "/bot" + token + "/sendMessage";

  for (let i = 0; i < chunks.length; i++) {
    const payload = {
      chat_id: config.telegramChatId,
      text: chunks[i],
      parse_mode: "HTML",
      disable_web_page_preview: true,
    };

    let response;
    try {
      response = UrlFetchApp.fetch(url, {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify(payload),
        muteHttpExceptions: true,
      });
    } catch (err) {
      const safeErr = redactTelegramBotToken_(
        err && err.message ? err.message : String(err),
        token
      );
      throw new Error(
        "Telegram sendMessage network error on chunk " +
          (i + 1) +
          "/" +
          chunks.length +
          ": " +
          safeErr
      );
    }

    const statusCode = response.getResponseCode();
    const rawBody = response.getContentText() || "";

    let parsed = null;
    try {
      parsed = JSON.parse(rawBody);
    } catch (e) {
      parsed = null;
    }

    if (statusCode !== 200 || !parsed || parsed.ok !== true) {
      const detail = redactTelegramBotToken_(
        extractTelegramErrorDetail_(rawBody),
        token
      );
      throw new Error(
        "Telegram sendMessage failed on chunk " +
          (i + 1) +
          "/" +
          chunks.length +
          " (HTTP " +
          statusCode +
          "): " +
          detail
      );
    }
  }

  return { chunksSent: chunks.length };
}
