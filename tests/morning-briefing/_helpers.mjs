import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

export const GAS_DIR = path.resolve(process.cwd(), "cloud", "morning-briefing");

export const ALL_GAS_FILES = [
  "Config.gs",
  "NotionClient.gs",
  "LinearClient.gs",
  "GmailClient.gs",
  "CalendarClient.gs",
  "NewsClient.gs",
  "Formatter.gs",
  "TelegramClient.gs",
  "Main.gs",
];

export function formatDateInTrt(date, pattern) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .formatToParts(date)
    .reduce((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {});

  if (pattern === "yyyy-MM-dd") {
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  if (pattern === "HH:mm") {
    return `${parts.hour}:${parts.minute}`;
  }
  if (pattern === "XXX") {
    return "+03:00";
  }
  throw new Error(`Unsupported test pattern: ${pattern}`);
}

function decodeXmlEntities(text) {
  return String(text)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#([0-9]+);/g, (_, dec) =>
      String.fromCodePoint(parseInt(dec, 10))
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function makeNamespace(prefix, uri) {
  return {
    getPrefix: () => prefix || "",
    getURI: () => uri || "",
  };
}

/**
 * Minimal JDOM2-compatible XmlService shim for Google Apps Script RSS 1.0/2.0
 * and Atom feed tests (supports namespaces, attributes, CDATA, and strict tag matching).
 */
export function parseXmlDocument(xmlInput) {
  const xml = String(xmlInput || "");
  if (!xml.trim()) {
    throw new Error("Premature end of file.");
  }

  let pos = 0;
  if (xml.charCodeAt(0) === 0xfeff) {
    throw new Error("Content is not allowed in prolog.");
  }

  const stack = [];
  let rootNode = null;

  function createElementWrapper(node) {
    return {
      getName: () => node.localName,
      getNamespace: () => makeNamespace(node.prefix, node.nsUri),
      getText: () => node.textParts.join(""),
      getAttribute: (name) =>
        Object.prototype.hasOwnProperty.call(node.attrs, name)
          ? { getValue: () => node.attrs[name] }
          : null,
      getChildren: (name, ns) => {
        if (!name) {
          return node.children.map(createElementWrapper);
        }
        const expectedUri =
          ns && typeof ns.getURI === "function" ? ns.getURI() : "";
        return node.children
          .filter(
            (child) =>
              child.localName === name && (child.nsUri || "") === expectedUri
          )
          .map(createElementWrapper);
      },
      getChild: (name, ns) => {
        const expectedUri =
          ns && typeof ns.getURI === "function" ? ns.getURI() : "";
        const found = node.children.find(
          (child) =>
            child.localName === name && (child.nsUri || "") === expectedUri
        );
        return found ? createElementWrapper(found) : null;
      },
      getChildText: (name, ns) => {
        const expectedUri =
          ns && typeof ns.getURI === "function" ? ns.getURI() : "";
        const found = node.children.find(
          (child) =>
            child.localName === name && (child.nsUri || "") === expectedUri
        );
        return found ? found.textParts.join("") : null;
      },
    };
  }

  while (pos < xml.length) {
    if (xml.startsWith("<!--", pos)) {
      const end = xml.indexOf("-->", pos + 4);
      if (end === -1) throw new Error("Unclosed XML comment.");
      pos = end + 3;
      continue;
    }
    if (xml.startsWith("<?", pos)) {
      const end = xml.indexOf("?>", pos + 2);
      if (end === -1) throw new Error("Unclosed XML processing instruction.");
      pos = end + 2;
      continue;
    }
    if (xml.startsWith("<![CDATA[", pos)) {
      const end = xml.indexOf("]]>", pos + 9);
      if (end === -1) throw new Error("Unclosed CDATA section.");
      if (stack.length > 0) {
        stack[stack.length - 1].textParts.push(xml.slice(pos + 9, end));
      }
      pos = end + 3;
      continue;
    }
    if (xml[pos] === "<") {
      if (xml[pos + 1] === "/") {
        const closeEnd = xml.indexOf(">", pos + 2);
        if (closeEnd === -1) throw new Error("Unclosed closing tag.");
        const closeName = xml.slice(pos + 2, closeEnd).trim();
        const popped = stack.pop();
        if (!popped || popped.rawName !== closeName) {
          throw new Error(`Mismatched closing tag </${closeName}>.`);
        }
        pos = closeEnd + 1;
        continue;
      }

      const tagEnd = xml.indexOf(">", pos + 1);
      if (tagEnd === -1) throw new Error("Unclosed opening tag.");
      let inside = xml.slice(pos + 1, tagEnd).trim();
      const selfClosing = inside.endsWith("/");
      if (selfClosing) {
        inside = inside.slice(0, -1).trim();
      }

      const nameMatch = inside.match(/^([^\s/>]+)/);
      if (!nameMatch) throw new Error("Malformed opening tag.");
      const rawName = nameMatch[1];
      const attrChunk = inside.slice(rawName.length);

      const parentNsMap =
        stack.length > 0 ? stack[stack.length - 1].nsMap : { "": "" };
      const nsMap = { ...parentNsMap };
      const attrs = {};

      const attrRegex = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let m;
      while ((m = attrRegex.exec(attrChunk)) !== null) {
        const attrName = m[1];
        const attrVal = decodeXmlEntities(m[2] !== undefined ? m[2] : m[3]);
        if (attrName === "xmlns") {
          nsMap[""] = attrVal;
        } else if (attrName.startsWith("xmlns:")) {
          nsMap[attrName.slice(6)] = attrVal;
        } else {
          attrs[attrName] = attrVal;
        }
      }

      const colonIdx = rawName.indexOf(":");
      const prefix = colonIdx !== -1 ? rawName.slice(0, colonIdx) : "";
      const localName = colonIdx !== -1 ? rawName.slice(colonIdx + 1) : rawName;
      const nsUri = nsMap[prefix] || "";

      const node = {
        rawName,
        prefix,
        localName,
        nsUri,
        nsMap,
        attrs,
        textParts: [],
        children: [],
      };

      if (stack.length > 0) {
        stack[stack.length - 1].children.push(node);
      } else if (!rootNode) {
        rootNode = node;
      } else {
        throw new Error("Multiple XML root elements.");
      }

      if (!selfClosing) {
        stack.push(node);
      }
      pos = tagEnd + 1;
      continue;
    }

    const nextTag = xml.indexOf("<", pos);
    const chunk = nextTag === -1 ? xml.slice(pos) : xml.slice(pos, nextTag);
    if (stack.length > 0) {
      stack[stack.length - 1].textParts.push(decodeXmlEntities(chunk));
    } else if (chunk.trim()) {
      throw new Error("Content outside root element.");
    }
    pos = nextTag === -1 ? xml.length : nextTag;
  }

  if (stack.length > 0 || !rootNode) {
    throw new Error("Unclosed XML elements or missing root element.");
  }

  return {
    getRootElement: () => createElementWrapper(rootNode),
  };
}

export function createMockMessage({
  id = "msg-1",
  from = "Sender <sender@example.com>",
  subject = "Hello",
  plainBody = "Body text",
  date = new Date("2026-12-15T10:15:00+03:00"),
  unread = true,
  starred = false,
  headers = {},
} = {}) {
  return {
    getId: () => id,
    getFrom: () => from,
    getSubject: () => subject,
    getPlainBody: () => plainBody,
    getDate: () => date,
    isUnread: () => unread,
    isStarred: () => starred,
    getHeader: (name) => {
      const target = String(name).toLowerCase();
      for (const [k, v] of Object.entries(headers)) {
        if (k.toLowerCase() === target) {
          return v;
        }
      }
      return "";
    },
  };
}

export function createMockThread({
  id = "thread-1",
  messages = [],
  important = false,
  starred = false,
  labels = [],
  permalink = "https://mail.google.com/mail/u/0/#inbox/thread-1",
} = {}) {
  return {
    getId: () => id,
    getMessages: () => messages,
    isImportant: () => important,
    hasStarredMessages: () => starred,
    getLabels: () => labels.map((name) => ({ getName: () => name })),
    getLastMessageDate: () =>
      messages.length > 0 ? messages[messages.length - 1].getDate() : null,
    getPermalink: () => permalink,
  };
}

function toHttpResponse(res) {
  const status = res.status ?? 200;
  const body =
    typeof res.body === "string" ? res.body : JSON.stringify(res.body);
  return {
    getResponseCode() {
      return status;
    },
    getContentText() {
      return body;
    },
  };
}

export function createGasContext({
  properties = {},
  omitDefaultProperties = false,
  files = ALL_GAS_FILES,
  fetchHandler = null,
  fetchAllHandler = null,
  enableFetchAll = true,
  calendarEvents = [],
  threads = [],
  gmailSearchThrows = null,
  existingTriggers = [],
  lockAcquired = true,
} = {}) {
  const logs = [];
  const fetchCalls = [];
  const fetchAllCalls = [];
  const searchCalls = [];
  const createdTriggers = [];
  const deletedTriggers = [];
  const propertyWrites = [];
  const lockEvents = [];

  const store = omitDefaultProperties
    ? { ...properties }
    : {
        TELEGRAM_BOT_TOKEN: "tg-secret-token",
        TELEGRAM_CHAT_ID: "123456789",
        NOTION_TOKEN: "notion-secret-token",
        NOTION_TASKS_DB_ID: "tasks-db-id",
        NOTION_NOTES_DB_ID: "notes-db-id",
        ...properties,
      };

  const urlFetchApp = {
    fetch(url, options) {
      fetchCalls.push({ url, options });
      if (!fetchHandler) {
        throw new Error(`Unexpected UrlFetchApp.fetch to ${url}`);
      }
      return toHttpResponse(fetchHandler(url, options));
    },
  };

  if (enableFetchAll) {
    urlFetchApp.fetchAll = function (requests) {
      fetchAllCalls.push(requests);
      if (fetchAllHandler) {
        return fetchAllHandler(requests).map(toHttpResponse);
      }
      return requests.map((req) => {
        const url = typeof req === "string" ? req : req.url;
        const options = typeof req === "string" ? {} : req;
        fetchCalls.push({ url, options, viaFetchAll: true });
        if (!fetchHandler) {
          throw new Error(`Unexpected UrlFetchApp.fetchAll to ${url}`);
        }
        return toHttpResponse(fetchHandler(url, options));
      });
    };
  }

  const sandbox = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    RegExp,
    Error,
    isFinite,
    isNaN,
    encodeURIComponent,
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperties() {
            return { ...store };
          },
          getProperty(key) {
            return Object.prototype.hasOwnProperty.call(store, key)
              ? store[key]
              : null;
          },
          setProperty(key, value) {
            propertyWrites.push({ key, value: String(value) });
            store[key] = String(value);
          },
          deleteProperty(key) {
            delete store[key];
          },
        };
      },
    },
    Utilities: {
      formatDate(date, _tz, pattern) {
        return formatDateInTrt(date, pattern);
      },
    },
    Logger: {
      log(msg) {
        logs.push(String(msg));
      },
    },
    LockService: {
      getScriptLock() {
        return {
          tryLock(timeoutMs) {
            lockEvents.push({ action: "tryLock", timeoutMs, ok: lockAcquired });
            return lockAcquired;
          },
          releaseLock() {
            lockEvents.push({ action: "releaseLock" });
          },
        };
      },
    },
    CalendarApp: {
      GuestStatus: { NO: "NO", YES: "YES", MAYBE: "MAYBE", OWNER: "OWNER" },
      getDefaultCalendar() {
        return {
          getId: () => "primary-user@example.com",
          getEvents() {
            return calendarEvents;
          },
        };
      },
    },
    GmailApp: {
      search(query, start, max) {
        searchCalls.push({ query, start, max });
        if (gmailSearchThrows) {
          throw gmailSearchThrows;
        }
        if (typeof start === "number" && typeof max === "number") {
          return threads.slice(start, start + max);
        }
        return threads;
      },
    },
    XmlService: {
      getNamespace(prefixOrUri, maybeUri) {
        if (maybeUri !== undefined) {
          return makeNamespace(prefixOrUri, maybeUri);
        }
        return makeNamespace("", prefixOrUri);
      },
      parse(xmlText) {
        return parseXmlDocument(xmlText);
      },
    },
    UrlFetchApp: urlFetchApp,
    ScriptApp: {
      WeekDay: {
        MONDAY: "MONDAY",
        TUESDAY: "TUESDAY",
        WEDNESDAY: "WEDNESDAY",
        THURSDAY: "THURSDAY",
        FRIDAY: "FRIDAY",
        SATURDAY: "SATURDAY",
        SUNDAY: "SUNDAY",
      },
      getProjectTriggers() {
        return existingTriggers;
      },
      deleteTrigger(trigger) {
        deletedTriggers.push(trigger);
      },
      newTrigger(handlerFunction) {
        const spec = { handlerFunction };
        const builder = {
          timeBased() {
            return builder;
          },
          everyDays(days) {
            spec.everyDays = days;
            return builder;
          },
          onWeekDay(day) {
            spec.onWeekDay = day;
            return builder;
          },
          atHour(hour) {
            spec.atHour = hour;
            return builder;
          },
          nearMinute(minute) {
            spec.nearMinute = minute;
            return builder;
          },
          inTimezone(tz) {
            spec.inTimezone = tz;
            return builder;
          },
          everyMinutes(minutes) {
            spec.everyMinutes = minutes;
            return builder;
          },
          everyHours(hours) {
            spec.everyHours = hours;
            return builder;
          },
          create() {
            createdTriggers.push(spec);
            return spec;
          },
        };
        return builder;
      },
    },
  };

  const context = vm.createContext(sandbox);
  for (const file of files) {
    const fullPath = path.join(GAS_DIR, file);
    const code = fs.readFileSync(fullPath, "utf8");
    vm.runInContext(code, context, { filename: fullPath });
  }

  return {
    context,
    store,
    logs,
    fetchCalls,
    fetchAllCalls,
    searchCalls,
    createdTriggers,
    deletedTriggers,
    propertyWrites,
    lockEvents,
  };
}
