import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const GAS_DIR = path.resolve(process.cwd(), "cloud", "morning-briefing");
const NEWS_TEST_FILES = ["Config.gs", "NewsClient.gs"];
const ALL_GAS_FILES = [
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

function formatDateInTrt(date, pattern) {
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
function parseXmlDocument(xmlInput) {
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
        const expectedUri = ns && typeof ns.getURI === "function" ? ns.getURI() : "";
        return node.children
          .filter(
            (child) =>
              child.localName === name && (child.nsUri || "") === expectedUri
          )
          .map(createElementWrapper);
      },
      getChild: (name, ns) => {
        const expectedUri = ns && typeof ns.getURI === "function" ? ns.getURI() : "";
        const found = node.children.find(
          (child) =>
            child.localName === name && (child.nsUri || "") === expectedUri
        );
        return found ? createElementWrapper(found) : null;
      },
      getChildText: (name, ns) => {
        const expectedUri = ns && typeof ns.getURI === "function" ? ns.getURI() : "";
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

function createNewsGasContext({
  properties = {},
  files = NEWS_TEST_FILES,
  fetchHandler = null,
  existingTriggers = [],
} = {}) {
  const logs = [];
  const fetchCalls = [];
  const createdTriggers = [];
  const deletedTriggers = [];
  const store = {
    TELEGRAM_BOT_TOKEN: "tg-secret-token",
    TELEGRAM_CHAT_ID: "123456789",
    NOTION_TOKEN: "notion-secret-token",
    NOTION_TASKS_DB_ID: "tasks-db-id",
    NOTION_NOTES_DB_ID: "notes-db-id",
    ...properties,
  };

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
            store[key] = String(value);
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
    CalendarApp: {
      GuestStatus: { NO: "NO" },
      getDefaultCalendar() {
        return {
          getEvents() {
            return [];
          },
        };
      },
    },
    GmailApp: {
      search() {
        return [];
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
    UrlFetchApp: {
      fetch(url, options) {
        fetchCalls.push({ url, options });
        if (!fetchHandler) {
          throw new Error(`Unexpected UrlFetchApp.fetch to ${url}`);
        }
        const res = fetchHandler(url, options);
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
      },
    },
    ScriptApp: {
      WeekDay: { SUNDAY: "SUNDAY", SATURDAY: "SATURDAY" },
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
    createdTriggers,
    deletedTriggers,
  };
}

test("parseFeedXml_ handles RSS 2.0 (with UTF-8 BOM), RSS 1.0 RDF with dc:date, and Atom rel='alternate' links", () => {
  const { context } = createNewsGasContext();

  const rss2WithBom = `\uFEFF<?xml version="1.0" encoding="utf-8"?>
    <rss version="2.0">
      <channel>
        <title>Anadolu Ajansı</title>
        <item>
          <title><![CDATA[Merkez Bankası faiz &amp; kararını açıkladı]]></title>
          <link>https://www.aa.com.tr/tr/ekonomi/1?a=1&amp;b=2</link>
          <pubDate>Sat, 19 Dec 2026 08:30:00 +0300</pubDate>
        </item>
        <item>
          <title>Unsafe Link Item</title>
          <link>javascript:alert(1)</link>
          <pubDate>Sat, 19 Dec 2026 08:00:00 +0300</pubDate>
        </item>
      </channel>
    </rss>`;

  const rssItems = Array.from(context.parseFeedXml_(rss2WithBom, "Anadolu Ajansı"));
  assert.equal(rssItems.length, 1);
  assert.equal(rssItems[0].title, "Merkez Bankası faiz &amp; kararını açıkladı");
  assert.equal(rssItems[0].url, "https://www.aa.com.tr/tr/ekonomi/1?a=1&b=2");
  assert.equal(rssItems[0].source, "Anadolu Ajansı");
  assert.equal(rssItems[0].publishedMs, Date.parse("Sat, 19 Dec 2026 08:30:00 +0300"));

  const rdfXml = `
    <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
             xmlns:dc="http://purl.org/dc/elements/1.1/"
             xmlns="http://purl.org/rss/1.0/">
      <channel><title>Nature</title></channel>
      <item rdf:about="https://www.nature.com/articles/s1">
        <title><![CDATA[In vivo editing of <i>Chd3</i> in mice]]></title>
        <link>https://www.nature.com/articles/s1</link>
        <dc:date>2026-12-18</dc:date>
      </item>
    </rdf:RDF>`;

  const rdfItems = Array.from(context.parseFeedXml_(rdfXml, "Nature"));
  assert.equal(rdfItems.length, 1);
  assert.equal(rdfItems[0].title, "In vivo editing of Chd3 in mice");
  assert.equal(rdfItems[0].url, "https://www.nature.com/articles/s1");
  assert.equal(rdfItems[0].publishedMs, Date.parse("2026-12-18"));

  const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <title>Atom Feed</title>
      <entry>
        <title>Open-Source Rust Runtime Update</title>
        <link rel="self" href="https://example.com/atom.xml" />
        <link rel="alternate" type="text/html" href="https://example.com/posts/rust-update" />
        <published>2026-12-18T14:00:00Z</published>
      </entry>
      <entry>
        <title>Fallback Omitted Rel</title>
        <link href="https://example.com/posts/omitted-rel" />
        <updated>2026-12-17T09:00:00Z</updated>
      </entry>
    </feed>`;

  const atomItems = Array.from(context.parseFeedXml_(atomXml, "Atom Source"));
  assert.equal(atomItems.length, 2);
  assert.equal(atomItems[0].url, "https://example.com/posts/rust-update");
  assert.equal(atomItems[1].url, "https://example.com/posts/omitted-rel");
  assert.equal(atomItems[1].publishedMs, Date.parse("2026-12-17T09:00:00Z"));
});

test("resolveNewsFeeds_ merges valid NEWS_FEEDS_JSON overrides and falls back cleanly on missing or invalid JSON", () => {
  const { context: invalidCtx } = createNewsGasContext({
    properties: { NEWS_FEEDS_JSON: "{not-valid-json" },
  });
  const invalidFeeds = invalidCtx.resolveNewsFeeds_();
  assert.equal(invalidFeeds["Teknoloji & AI"].length, 3);
  assert.equal(invalidFeeds.Bilim.length, 2);

  const customMap = {
    "Teknoloji & AI": [
      { name: "Custom Tech", url: "https://tech.example.com/rss.xml" },
      { name: "Blocked JS", url: "javascript:alert(1)" },
    ],
    Bilim: [{ name: "Invalid Only", url: "ftp://example.com/feed" }],
    Ekonomi: [],
  };
  const { context: customCtx } = createNewsGasContext({
    properties: { NEWS_FEEDS_JSON: JSON.stringify(customMap) },
  });
  const merged = customCtx.resolveNewsFeeds_();
  assert.deepEqual(
    Array.from(merged["Teknoloji & AI"]).map((f) => ({ name: f.name, url: f.url })),
    [{ name: "Custom Tech", url: "https://tech.example.com/rss.xml" }]
  );
  // All-invalid array falls back to defaults for Bilim.
  assert.equal(merged.Bilim.length, 2);
  // Explicit empty array clears Ekonomi.
  assert.equal(merged.Ekonomi.length, 0);
  // Untouched categories preserve defaults.
  assert.equal(merged["Türkiye Gündemi"].length, 3);
});

test("fetchWeekendNewsDigest filters 7-day window, deduplicates Jaccard >= 0.6, isolates partial feed failures, and caps at 4 per category", () => {
  const customFeeds = {
    "Teknoloji & AI": [
      { name: "TechOne", url: "https://feeds.example.com/tech1.xml" },
      { name: "TechTwo", url: "https://feeds.example.com/tech2.xml" },
      { name: "BrokenHTTP", url: "https://feeds.example.com/broken.xml" },
    ],
    Ekonomi: [{ name: "BrokenXML", url: "https://feeds.example.com/badxml.xml" }],
    "Türkiye Gündemi": [{ name: "UndatedTR", url: "https://feeds.example.com/undated.xml" }],
    "Dünya Siyaseti": [],
    Bilim: [{ name: "ScienceAtom", url: "https://feeds.example.com/science.atom" }],
  };

  const { context } = createNewsGasContext({
    properties: { NEWS_FEEDS_JSON: JSON.stringify(customFeeds) },
    fetchHandler(url) {
      if (url.endsWith("/tech1.xml")) {
        return {
          status: 200,
          body: `<rss version="2.0"><channel>
            <item><title>OpenAI releases GPT-5 reasoning model</title><link>https://example.com/t1</link><pubDate>Fri, 18 Dec 2026 12:00:00 GMT</pubDate></item>
            <item><title>Linux 6.18 kernel enters release candidate phase</title><link>https://example.com/t2</link><pubDate>Thu, 17 Dec 2026 10:00:00 GMT</pubDate></item>
            <item><title>Rust compiler speeds up incremental builds</title><link>https://example.com/t3</link><pubDate>Wed, 16 Dec 2026 10:00:00 GMT</pubDate></item>
            <item><title>WebAssembly gains native GC optimization</title><link>https://example.com/t4</link><pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate></item>
            <item><title>Old news outside 7 days</title><link>https://example.com/old</link><pubDate>Thu, 10 Dec 2026 10:00:00 GMT</pubDate></item>
          </channel></rss>`,
        };
      }
      if (url.endsWith("/tech2.xml")) {
        return {
          status: 200,
          body: `<rss version="2.0"><channel>
            <item><title>OpenAI releases GPT-5 reasoning model today</title><link>https://other.example.com/dup</link><pubDate>Fri, 18 Dec 2026 11:00:00 GMT</pubDate></item>
            <item><title>Quantum chip error rate drops sharply</title><link>https://other.example.com/t5</link><pubDate>Sat, 19 Dec 2026 06:00:00 GMT</pubDate></item>
          </channel></rss>`,
        };
      }
      if (url.endsWith("/broken.xml")) {
        return { status: 503, body: "Service Unavailable" };
      }
      if (url.endsWith("/badxml.xml")) {
        return { status: 200, body: "<rss><channel><item><title>Unclosed" };
      }
      if (url.endsWith("/undated.xml")) {
        return {
          status: 200,
          body: `<rss version="2.0"><channel>
            <item><title>İzmir raylı sistem hattı genişletildi</title><link>https://tr.example.com/1</link></item>
          </channel></rss>`,
        };
      }
      if (url.endsWith("/science.atom")) {
        return {
          status: 200,
          body: `<feed xmlns="http://www.w3.org/2005/Atom">
            <entry>
              <title>JWST detects water vapor on exoplanet</title>
              <link rel="alternate" href="https://sci.example.com/jwst" />
              <published>2026-12-18T18:00:00Z</published>
            </entry>
          </feed>`,
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const digest = context.fetchWeekendNewsDigest(
    new Date("2026-12-19T10:00:00+03:00")
  );
  const categories = Array.from(digest.categories);
  const errors = Array.from(digest.errors);

  assert.equal(categories.length, 5);
  assert.deepEqual(
    categories.map((c) => c.name),
    ["Teknoloji & AI", "Ekonomi", "Türkiye Gündemi", "Dünya Siyaseti", "Bilim"]
  );

  // Tech: Quantum chip (Sat) + GPT-5 (Fri, dup dropped) + Linux (Thu) + Rust (Wed) = top 4; WebAssembly (Tue) trimmed, Old dropped.
  const techTitles = Array.from(categories[0].items).map((i) => i.title);
  assert.deepEqual(techTitles, [
    "Quantum chip error rate drops sharply",
    "OpenAI releases GPT-5 reasoning model",
    "Linux 6.18 kernel enters release candidate phase",
    "Rust compiler speeds up incremental builds",
  ]);

  // Undated fallback preserved for feed that omits all timestamps.
  assert.equal(categories[2].items.length, 1);
  assert.equal(
    categories[2].items[0].title,
    "İzmir raylı sistem hattı genişletildi"
  );

  // Atom entry parsed for Bilim.
  assert.equal(categories[4].items.length, 1);
  assert.equal(categories[4].items[0].url, "https://sci.example.com/jwst");

  // Two isolated feed errors captured cleanly.
  assert.equal(errors.length, 2);
  assert.match(errors[0], /^Teknoloji & AI \/ BrokenHTTP: HTTP 503/);
  assert.match(errors[1], /^Ekonomi \/ BrokenXML: XML parse failed/);
});

test("formatWeekendNewsDigest escapes HTML/URLs, handles empty categories, and formats Turkish clickable links", () => {
  const { context } = createNewsGasContext({ files: ALL_GAS_FILES });

  const html = context.formatWeekendNewsDigest({
    dateLabel: "Cumartesi, 19 Aralık 2026",
    categories: [
      {
        name: "Teknoloji & AI",
        items: [
          {
            title: "AI <Safety> & Policy",
            url: 'https://example.com/news?a=1&b="2"',
            source: "Tech <Daily>",
          },
          {
            title: "Unsafe Scheme Filtered",
            url: "javascript:alert(1)",
            source: "BadSource",
          },
        ],
      },
      {
        name: "Ekonomi",
        items: [],
      },
    ],
    errors: ["Bilim / Nature: HTTP 502"],
  });

  assert.equal(html.includes("🗞️ <b>Hafta Sonu Haber Özeti</b>"), true);
  assert.equal(html.includes("<i>Cumartesi, 19 Aralık 2026</i>"), true);
  assert.equal(html.includes("🤖 <b>Teknoloji &amp; AI</b>"), true);
  assert.equal(
    html.includes(
      '<a href="https://example.com/news?a=1&amp;b=&quot;2&quot;"><b>AI &lt;Safety&gt; &amp; Policy</b></a> <i>(Tech &lt;Daily&gt;)</i>'
    ),
    true
  );
  assert.equal(html.includes("javascript:alert(1)"), false);
  assert.equal(html.includes("<b>Unsafe Scheme Filtered</b>"), true);
  assert.equal(
    html.includes("<i>Bu kategoride son 7 gün için haber bulunamadı.</i>"),
    true
  );
  assert.equal(html.includes("⚠️ <b>Sistem Notu</b>"), true);
  assert.equal(html.includes("Bilim / Nature: HTTP 502"), true);
});

test("testWeekendNewsNow and sendWeekendNewsDigest deliver multi-chunk Telegram HTML cleanly", () => {
  const sentChunks = [];
  const customFeeds = {
    "Teknoloji & AI": [
      { name: "FeedA", url: "https://feeds.example.com/a.xml" },
      { name: "FeedB", url: "https://feeds.example.com/b.xml" },
    ],
    Ekonomi: [{ name: "FeedC", url: "https://feeds.example.com/c.xml" }],
    "Türkiye Gündemi": [{ name: "FeedD", url: "https://feeds.example.com/d.xml" }],
    "Dünya Siyaseti": [{ name: "FeedE", url: "https://feeds.example.com/e.xml" }],
    Bilim: [{ name: "FeedF", url: "https://feeds.example.com/f.xml" }],
  };

  const makeLongRss = (key) => {
    const items = [1, 2, 3, 4]
      .map((n) => {
        const distinctDetails = Array.from(
          { length: 24 },
          (_, w) => `konu${key}${n}madde${w}analiz${n}${w}`
        ).join(" ");
        return `<item><title>Haber ${key.toUpperCase()} #${n}: ${distinctDetails}</title><link>https://news.example.com/${key}/${n}</link><pubDate>${new Date().toUTCString()}</pubDate></item>`;
      })
      .join("");
    return `<rss version="2.0"><channel>${items}</channel></rss>`;
  };

  const { context } = createNewsGasContext({
    files: ALL_GAS_FILES,
    properties: { NEWS_FEEDS_JSON: JSON.stringify(customFeeds) },
    fetchHandler(url, options) {
      if (url.startsWith("https://feeds.example.com/")) {
        const key = path.basename(url, ".xml");
        return { status: 200, body: makeLongRss(key) };
      }
      if (url.startsWith("https://api.telegram.org/")) {
        sentChunks.push(JSON.parse(options.payload).text);
        return { status: 200, body: { ok: true, result: { message_id: sentChunks.length } } };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const result = context.testWeekendNewsNow();
  assert.equal(result.errors.length, 0);
  assert.equal(result.chunksSent > 1, true);
  assert.equal(sentChunks.length, result.chunksSent);

  for (const chunk of sentChunks) {
    assert.equal(chunk.length <= 4000, true);
    // Verify no unclosed <b> or <a> tags inside any chunk.
    assert.equal(
      (chunk.match(/<b>/g) || []).length,
      (chunk.match(/<\/b>/g) || []).length
    );
    assert.equal(
      (chunk.match(/<a /g) || []).length,
      (chunk.match(/<\/a>/g) || []).length
    );
  }

  const combined = sentChunks.join("\n");
  assert.equal(combined.includes("🗞️ <b>Hafta Sonu Haber Özeti</b>"), true);
  assert.equal(combined.includes("Bilim"), true);
});
