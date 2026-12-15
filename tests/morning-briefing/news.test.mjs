import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { ALL_GAS_FILES, createGasContext } from "./_helpers.mjs";

const NEWS_TEST_FILES = ["Config.gs", "NewsClient.gs"];

test("parseFeedXml_ decodes CDATA HTML entities once and handles RSS 2.0 (with BOM), RSS 1.0 RDF, and Atom", () => {
  const { context } = createGasContext({ files: NEWS_TEST_FILES });

  const rss2WithBom = `\uFEFF<?xml version="1.0" encoding="utf-8"?>
    <rss version="2.0">
      <channel>
        <title>Anadolu Ajansı</title>
        <item>
          <title><![CDATA[Merkez Bankası faiz &amp; kararını açıkladı &#8217;26 &mdash; özet]]></title>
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
  assert.equal(
    rssItems[0].title,
    "Merkez Bankası faiz & kararını açıkladı ’26 — özet"
  );
  assert.equal(rssItems[0].url, "https://www.aa.com.tr/tr/ekonomi/1?a=1&b=2");
  assert.equal(rssItems[0].source, "Anadolu Ajansı");
  assert.equal(
    rssItems[0].publishedMs,
    Date.parse("Sat, 19 Dec 2026 08:30:00 +0300")
  );

  // Confirm downstream Telegram HTML escaping happens once (never &amp;amp;).
  const { context: fmtCtx } = createGasContext({ files: ALL_GAS_FILES });
  const digestHtml = fmtCtx.formatWeekendNewsDigest({
    dateLabel: "Cumartesi, 19 Aralık 2026",
    categories: [{ name: "Ekonomi", items: rssItems }],
  });
  assert.equal(digestHtml.includes("faiz &amp; kararını"), true);
  assert.equal(digestHtml.includes("&amp;amp;"), false);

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

test("resolveNewsFeeds_ uses official HN RSS, merges valid NEWS_FEEDS_JSON overrides, and logs warnings on invalid JSON or unknown categories", () => {
  const { context: invalidCtx, logs: invalidLogs } = createGasContext({
    files: NEWS_TEST_FILES,
    properties: { NEWS_FEEDS_JSON: "{not-valid-json" },
  });
  const invalidFeeds = invalidCtx.resolveNewsFeeds_();
  assert.equal(invalidFeeds["Teknoloji & AI"].length, 3);
  assert.equal(
    Array.from(invalidFeeds["Teknoloji & AI"]).some(
      (f) => f.url === "https://news.ycombinator.com/rss"
    ),
    true
  );
  assert.equal(invalidFeeds.Bilim.length, 2);
  assert.equal(
    invalidLogs.some((l) => l.includes("NEWS_FEEDS_JSON is invalid JSON")),
    true
  );

  const customMap = {
    "Teknoloji & AI": [
      { name: "Custom Tech", url: "https://tech.example.com/rss.xml" },
      { name: "Blocked JS", url: "javascript:alert(1)" },
    ],
    Bilim: [{ name: "Invalid Only", url: "ftp://example.com/feed" }],
    Ekonomi: [],
    Spor: [{ name: "Unknown Category", url: "https://sports.example.com/rss" }],
  };
  const { context: customCtx, logs: customLogs } = createGasContext({
    files: NEWS_TEST_FILES,
    properties: { NEWS_FEEDS_JSON: JSON.stringify(customMap) },
  });
  const merged = customCtx.resolveNewsFeeds_();
  assert.deepEqual(
    Array.from(merged["Teknoloji & AI"]).map((f) => ({ name: f.name, url: f.url })),
    [{ name: "Custom Tech", url: "https://tech.example.com/rss.xml" }]
  );
  assert.equal(merged.Bilim.length, 2);
  assert.equal(merged.Ekonomi.length, 0);
  assert.equal(merged["Türkiye Gündemi"].length, 3);
  assert.equal(
    customLogs.some((l) => l.includes("unrecognized category 'Spor'")),
    true
  );
});

test("fetchWeekendNewsDigest uses fetchAll, enforces round-robin source diversity, filters 7-day window, deduplicates Jaccard >= 0.6, and isolates partial failures", () => {
  const customFeeds = {
    "Teknoloji & AI": [
      { name: "TechOne", url: "https://feeds.example.com/tech1.xml" },
      { name: "TechTwo", url: "https://feeds.example.com/tech2.xml" },
      { name: "BrokenHTTP", url: "https://feeds.example.com/broken.xml" },
    ],
    Ekonomi: [{ name: "BrokenXML", url: "https://feeds.example.com/badxml.xml" }],
    "Türkiye Gündemi": [
      { name: "WireFeed", url: "https://feeds.example.com/wire.xml" },
      { name: "BBC Türkçe", url: "https://feeds.example.com/bbc-tr.xml" },
      { name: "DW Türkçe", url: "https://feeds.example.com/dw-tr.xml" },
    ],
    "Dünya Siyaseti": [],
    Bilim: [{ name: "ScienceAtom", url: "https://feeds.example.com/science.atom" }],
  };

  const { context, fetchAllCalls } = createGasContext({
    files: NEWS_TEST_FILES,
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
      if (url.endsWith("/wire.xml")) {
        return {
          status: 200,
          body: `<rss version="2.0"><channel>
            <item><title>Wire story alpha one</title><link>https://wire.example.com/1</link><pubDate>Sat, 19 Dec 2026 06:50:00 GMT</pubDate></item>
            <item><title>Wire story beta two</title><link>https://wire.example.com/2</link><pubDate>Sat, 19 Dec 2026 06:40:00 GMT</pubDate></item>
            <item><title>Wire story gamma three</title><link>https://wire.example.com/3</link><pubDate>Sat, 19 Dec 2026 06:30:00 GMT</pubDate></item>
            <item><title>Wire story delta four</title><link>https://wire.example.com/4</link><pubDate>Sat, 19 Dec 2026 06:20:00 GMT</pubDate></item>
          </channel></rss>`,
        };
      }
      if (url.endsWith("/bbc-tr.xml")) {
        return {
          status: 200,
          body: `<rss version="2.0"><channel>
            <item><title>BBC analiz enerji koridoru</title><link>https://bbc.example.com/1</link><pubDate>Fri, 18 Dec 2026 18:00:00 GMT</pubDate></item>
          </channel></rss>`,
        };
      }
      if (url.endsWith("/dw-tr.xml")) {
        return {
          status: 200,
          body: `<rss version="2.0"><channel>
            <item><title>DW rapor teknoloji ihracatı</title><link>https://dw.example.com/1</link><pubDate>Fri, 18 Dec 2026 17:00:00 GMT</pubDate></item>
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

  assert.equal(fetchAllCalls.length, 1);
  assert.equal(categories.length, 5);
  assert.deepEqual(
    categories.map((c) => c.name),
    ["Teknoloji & AI", "Ekonomi", "Türkiye Gündemi", "Dünya Siyaseti", "Bilim"]
  );

  const techTitles = Array.from(categories[0].items).map((i) => i.title);
  assert.deepEqual(techTitles, [
    "Quantum chip error rate drops sharply",
    "OpenAI releases GPT-5 reasoning model",
    "Linux 6.18 kernel enters release candidate phase",
    "Rust compiler speeds up incremental builds",
  ]);

  // Round-robin source diversity: WireFeed has 4 newer items, yet BBC Türkçe & DW Türkçe each get a slot.
  const trSources = Array.from(categories[2].items).map((i) => i.source);
  assert.equal(trSources.includes("WireFeed"), true);
  assert.equal(trSources.includes("BBC Türkçe"), true);
  assert.equal(trSources.includes("DW Türkçe"), true);
  assert.equal(categories[2].items.length, 4);

  assert.equal(categories[4].items.length, 1);
  assert.equal(categories[4].items[0].url, "https://sci.example.com/jwst");

  assert.equal(errors.length, 2);
  assert.match(errors[0], /^Teknoloji & AI \/ BrokenHTTP: HTTP 503/);
  assert.match(errors[1], /^Ekonomi \/ BrokenXML: XML parse failed/);
});

test("fetchWeekendNewsDigest falls back to isolated per-feed fetches when UrlFetchApp.fetchAll throws and redacts URL query strings in errors", () => {
  const customFeeds = {
    "Teknoloji & AI": [
      { name: "HealthyFeed", url: "https://feeds.example.com/ok.xml" },
      {
        name: "TimeoutFeed",
        url: "https://feeds.example.com/dead.xml?api_key=super_secret_query",
      },
    ],
    Ekonomi: [],
    "Türkiye Gündemi": [],
    "Dünya Siyaseti": [],
    Bilim: [],
  };

  const { context, fetchAllCalls } = createGasContext({
    files: NEWS_TEST_FILES,
    properties: { NEWS_FEEDS_JSON: JSON.stringify(customFeeds) },
    fetchAllHandler() {
      throw new Error("Timeout: https://feeds.example.com/dead.xml?api_key=super_secret_query");
    },
    fetchHandler(url) {
      if (url.includes("dead.xml")) {
        throw new Error(`Timeout: ${url}`);
      }
      return {
        status: 200,
        body: `<rss version="2.0"><channel>
          <item><title>Fallback survived</title><link>https://ok.example.com/1</link><pubDate>Fri, 18 Dec 2026 12:00:00 GMT</pubDate></item>
        </channel></rss>`,
      };
    },
  });

  const digest = context.fetchWeekendNewsDigest(
    new Date("2026-12-19T10:00:00+03:00")
  );
  assert.equal(fetchAllCalls.length, 1);
  assert.equal(digest.categories[0].items.length, 1);
  assert.equal(digest.categories[0].items[0].title, "Fallback survived");
  assert.equal(digest.errors.length, 1);
  assert.equal(digest.errors[0].includes("super_secret_query"), false);
  assert.equal(digest.errors[0].includes("?[REDACTED]"), true);
});

test("formatWeekendNewsDigest escapes HTML/URLs, handles empty categories, and formats Turkish clickable links", () => {
  const { context } = createGasContext({ files: ALL_GAS_FILES });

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

  const { context } = createGasContext({
    files: ALL_GAS_FILES,
    properties: { NEWS_FEEDS_JSON: JSON.stringify(customFeeds) },
    fetchHandler(url, options) {
      if (url.startsWith("https://feeds.example.com/")) {
        const key = path.basename(url, ".xml");
        return { status: 200, body: makeLongRss(key) };
      }
      if (url.startsWith("https://api.telegram.org/")) {
        sentChunks.push(JSON.parse(options.payload).text);
        return {
          status: 200,
          body: { ok: true, result: { message_id: sentChunks.length } },
        };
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
