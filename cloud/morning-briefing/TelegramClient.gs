/**
 * Jarvis OS — Telegram Bot Delivery Client
 *
 * Chunks long HTML briefings safely along newline boundaries (staying under
 * Telegram's 4096-character message limit) and delivers them via Bot API.
 */

const TELEGRAM_API_BASE_URL_ = "https://api.telegram.org";
const TELEGRAM_DEFAULT_MAX_LENGTH_ = 4000;

/**
 * Splits an oversized single line into pieces of at most maxLength characters,
 * preferring whitespace boundaries and avoiding breaks inside HTML entities.
 *
 * @param {string} line
 * @param {number} maxLength
 * @return {Array<string>}
 */
function splitOversizedLine_(line, maxLength) {
  const pieces = [];
  let remaining = line;

  while (remaining.length > maxLength) {
    let cut = remaining.lastIndexOf(" ", maxLength);
    if (cut <= 0) {
      cut = maxLength;
    }

    // Avoid splitting inside an HTML tag (<...>) or entity (&...;).
    const candidate = remaining.slice(0, cut);
    const lastOpenTag = candidate.lastIndexOf("<");
    const lastCloseTag = candidate.lastIndexOf(">");
    if (lastOpenTag > lastCloseTag && lastOpenTag > 0) {
      cut = lastOpenTag;
    } else {
      const lastAmp = candidate.lastIndexOf("&");
      const lastSemi = candidate.lastIndexOf(";");
      if (lastAmp > lastSemi && lastAmp > 0 && cut - lastAmp <= 10) {
        cut = lastAmp;
      }
    }

    if (cut <= 0) {
      cut = maxLength;
    }

    const piece = remaining.slice(0, cut).trimEnd();
    if (piece.length > 0) {
      pieces.push(piece);
    }
    remaining = remaining.slice(cut).trimStart();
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

    const response = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });

    const statusCode = response.getResponseCode();
    const rawBody = response.getContentText() || "";

    let parsed = null;
    try {
      parsed = JSON.parse(rawBody);
    } catch (e) {
      parsed = null;
    }

    if (statusCode !== 200 || !parsed || parsed.ok !== true) {
      const detail = extractTelegramErrorDetail_(rawBody);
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
