/**
 * Jarvis OS — Zero-Cost Public RSS/Atom Weekend News Client
 *
 * Fetches curated public RSS 1.0/2.0 and Atom feeds via UrlFetchApp + XmlService
 * across 5 Turkish digest categories, supports optional NEWS_FEEDS_JSON overrides
 * in ScriptProperties, filters items to the past 7 days, deduplicates similar
 * headlines (token Jaccard >= 0.6), and isolates every feed fetch inside its
 * own try/catch. Requires zero API keys.
 */

const NEWS_CATEGORY_ORDER_ = [
  "Teknoloji & AI",
  "Ekonomi",
  "Türkiye Gündemi",
  "Dünya Siyaseti",
  "Bilim",
];

const DEFAULT_NEWS_FEEDS_ = {
  "Teknoloji & AI": [
    {
      name: "Ars Technica",
      url: "https://feeds.arstechnica.com/arstechnica/index",
    },
    {
      name: "Hacker News",
      url: "https://hnrss.org/frontpage",
    },
    {
      name: "MIT Technology Review",
      url: "https://www.technologyreview.com/feed/",
    },
  ],
  Ekonomi: [
    {
      name: "Bloomberg HT",
      url: "https://www.bloomberght.com/rss",
    },
    {
      name: "BBC Business",
      url: "https://feeds.bbci.co.uk/news/business/rss.xml",
    },
  ],
  "Türkiye Gündemi": [
    {
      name: "BBC Türkçe",
      url: "https://feeds.bbci.co.uk/turkce/rss.xml",
    },
    {
      name: "DW Türkçe",
      url: "https://rss.dw.com/xml/rss-tur-all",
    },
    {
      name: "Anadolu Ajansı",
      url: "https://www.aa.com.tr/tr/rss/default?cat=guncel",
    },
  ],
  "Dünya Siyaseti": [
    {
      name: "BBC World",
      url: "https://feeds.bbci.co.uk/news/world/rss.xml",
    },
    {
      name: "NPR World",
      url: "https://feeds.npr.org/1004/rss.xml",
    },
    {
      name: "Al Jazeera",
      url: "https://www.aljazeera.com/xml/rss/all.xml",
    },
  ],
  Bilim: [
    {
      name: "ScienceDaily",
      url: "https://www.sciencedaily.com/rss/all.xml",
    },
    {
      name: "Nature",
      url: "https://www.nature.com/nature.rss",
    },
  ],
};

const NEWS_FEEDS_JSON_KEY_ = "NEWS_FEEDS_JSON";
const NEWS_LOOKBACK_DAYS_ = 7;
const NEWS_MAX_ITEMS_PER_CATEGORY_ = 4;
const NEWS_DEDUP_JACCARD_THRESHOLD_ = 0.6;
const NEWS_FUTURE_SKEW_MS_ = 24 * 60 * 60 * 1000;
const DAY_MS_ = 24 * 60 * 60 * 1000;

const ATOM_NAMESPACE_URI_ = "http://www.w3.org/2005/Atom";
const DC_NAMESPACE_URI_ = "http://purl.org/dc/elements/1.1/";
const RSS1_NAMESPACE_URI_ = "http://purl.org/rss/1.0/";

/**
 * Validates that a candidate news URL uses http(s) with a non-empty host and
 * contains no whitespace, quotes, or angle brackets.
 *
 * @param {*} rawUrl
 * @return {boolean}
 */
function isValidNewsHttpUrl_(rawUrl) {
  if (typeof rawUrl !== "string") {
    return false;
  }
  const trimmed = rawUrl.trim();
  return /^https?:\/\/[^/\s?#"'<>]+(?:[/?#][^\s"'<>]*)?$/i.test(trimmed);
}

/**
 * Extracts a readable fallback feed name from a valid HTTP(S) URL.
 *
 * @param {string} url
 * @return {string}
 */
function extractFeedNameFallback_(url) {
  const match = String(url || "").match(/^https?:\/\/([^/?#]+)/i);
  if (!match || !match[1]) {
    return "RSS";
  }
  return match[1].replace(/^www\./i, "");
}

/**
 * Clones the default curated feed map so overrides never mutate constants.
 *
 * @return {Object<string, Array<{name: string, url: string}>>}
 */
function cloneDefaultNewsFeeds_() {
  const cloned = {};
  for (let i = 0; i < NEWS_CATEGORY_ORDER_.length; i++) {
    const category = NEWS_CATEGORY_ORDER_[i];
    const list = DEFAULT_NEWS_FEEDS_[category] || [];
    cloned[category] = list.map(function (entry) {
      return {
        name: entry.name,
        url: entry.url,
      };
    });
  }
  return cloned;
}

/**
 * Resolves per-category RSS/Atom feeds by merging optional NEWS_FEEDS_JSON
 * overrides from ScriptProperties onto DEFAULT_NEWS_FEEDS_. Falls back cleanly
 * to defaults when missing or invalid JSON.
 *
 * @return {Object<string, Array<{name: string, url: string}>>}
 */
function resolveNewsFeeds_() {
  const resolved = cloneDefaultNewsFeeds_();
  const scriptProps =
    typeof PropertiesService !== "undefined" &&
    PropertiesService &&
    typeof PropertiesService.getScriptProperties === "function"
      ? PropertiesService.getScriptProperties()
      : null;

  if (!scriptProps) {
    return resolved;
  }

  let rawJson = "";
  if (typeof scriptProps.getProperty === "function") {
    rawJson = scriptProps.getProperty(NEWS_FEEDS_JSON_KEY_);
  } else if (typeof scriptProps.getProperties === "function") {
    rawJson = (scriptProps.getProperties() || {})[NEWS_FEEDS_JSON_KEY_];
  }

  if (typeof rawJson !== "string" || !rawJson.trim()) {
    return resolved;
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return resolved;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return resolved;
  }

  for (let i = 0; i < NEWS_CATEGORY_ORDER_.length; i++) {
    const category = NEWS_CATEGORY_ORDER_[i];
    if (!Object.prototype.hasOwnProperty.call(parsed, category)) {
      continue;
    }

    const overrideList = parsed[category];
    if (!Array.isArray(overrideList)) {
      continue;
    }

    if (overrideList.length === 0) {
      resolved[category] = [];
      continue;
    }

    const validOverrides = [];
    for (let j = 0; j < overrideList.length; j++) {
      const entry = overrideList[j];
      if (!entry || typeof entry !== "object") {
        continue;
      }
      const url = typeof entry.url === "string" ? entry.url.trim() : "";
      if (!isValidNewsHttpUrl_(url)) {
        continue;
      }
      const rawName = typeof entry.name === "string" ? entry.name.trim() : "";
      validOverrides.push({
        name: rawName || extractFeedNameFallback_(url),
        url: url,
      });
    }

    if (validOverrides.length > 0) {
      resolved[category] = validOverrides;
    }
  }

  return resolved;
}

/**
 * Strips leading UTF-8 BOM and whitespace before XML parsing so feeds such as
 * Anadolu Ajansı parse cleanly in XmlService.
 *
 * @param {string} xmlText
 * @return {string}
 */
function sanitizeXmlProlog_(xmlText) {
  return String(xmlText || "")
    .replace(/^\uFEFF+/, "")
    .trim();
}

/**
 * Normalizes extracted feed text, stripping harmless inline formatting tags
 * occasionally embedded inside CDATA titles (e.g. <i>Chd3</i> in Nature RSS).
 *
 * @param {*} rawText
 * @return {string}
 */
function cleanNewsText_(rawText) {
  if (rawText === undefined || rawText === null) {
    return "";
  }
  return String(rawText)
    .replace(/<\/?(?:i|em|b|strong|sup|sub|u|span)\b[^>]*>/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Resolves an XmlService Namespace safely, returning null if unsupported.
 *
 * @param {string} uri
 * @return {Object|null}
 */
function getXmlNamespaceSafe_(uri) {
  if (
    typeof XmlService === "undefined" ||
    !XmlService ||
    typeof XmlService.getNamespace !== "function"
  ) {
    return null;
  }
  try {
    return XmlService.getNamespace(uri);
  } catch (err) {
    return null;
  }
}

/**
 * Reads an XmlService element's local name in lowercase.
 *
 * @param {Object} element
 * @return {string}
 */
function getXmlLocalName_(element) {
  if (!element || typeof element.getName !== "function") {
    return "";
  }
  return String(element.getName() || "").toLowerCase();
}

/**
 * Reads an XmlService element's namespace URI safely.
 *
 * @param {Object} element
 * @return {string}
 */
function getXmlNamespaceUri_(element) {
  if (!element || typeof element.getNamespace !== "function") {
    return "";
  }
  const ns = element.getNamespace();
  if (!ns || typeof ns.getURI !== "function") {
    return "";
  }
  return String(ns.getURI() || "");
}

/**
 * Returns direct child elements matching a local name, optionally restricted to
 * a namespace URI. Checks typed XmlService.getChildren(name, ns) first and falls
 * back to scanning getChildren() for maximum compatibility across RSS 1.0/2.0/Atom.
 *
 * @param {Object} parent
 * @param {string} localName
 * @param {string=} namespaceUri
 * @return {Array<Object>}
 */
function findXmlChildren_(parent, localName, namespaceUri) {
  if (!parent || typeof parent.getChildren !== "function") {
    return [];
  }

  const targetLower = String(localName || "").toLowerCase();
  if (namespaceUri) {
    const ns = getXmlNamespaceSafe_(namespaceUri);
    if (ns) {
      const typed = parent.getChildren(localName, ns);
      if (Array.isArray(typed) && typed.length > 0) {
        return typed;
      }
    }
  } else {
    const plain = parent.getChildren(localName);
    if (Array.isArray(plain) && plain.length > 0) {
      return plain;
    }
  }

  const allChildren = parent.getChildren() || [];
  const matches = [];
  for (let i = 0; i < allChildren.length; i++) {
    const child = allChildren[i];
    if (getXmlLocalName_(child) !== targetLower) {
      continue;
    }
    if (namespaceUri && getXmlNamespaceUri_(child) !== namespaceUri) {
      continue;
    }
    matches.push(child);
  }
  return matches;
}

/**
 * Finds the first child matching a local name, preferring the parent's own or
 * empty namespace before falling back to any namespace.
 *
 * @param {Object} parent
 * @param {string} localName
 * @param {string=} namespaceUri
 * @return {Object|null}
 */
function findFirstXmlChild_(parent, localName, namespaceUri) {
  if (namespaceUri) {
    const scoped = findXmlChildren_(parent, localName, namespaceUri);
    return scoped.length > 0 ? scoped[0] : null;
  }

  const parentNsUri = getXmlNamespaceUri_(parent);
  if (parentNsUri) {
    const sameNs = findXmlChildren_(parent, localName, parentNsUri);
    if (sameNs.length > 0) {
      return sameNs[0];
    }
  }

  const anyNs = findXmlChildren_(parent, localName);
  return anyNs.length > 0 ? anyNs[0] : null;
}

/**
 * Reads an attribute value from an XmlService element safely.
 *
 * @param {Object} element
 * @param {string} attrName
 * @return {string}
 */
function getXmlAttr_(element, attrName) {
  if (!element || typeof element.getAttribute !== "function") {
    return "";
  }
  const attr = element.getAttribute(attrName);
  if (!attr || typeof attr.getValue !== "function") {
    return "";
  }
  return String(attr.getValue() || "").trim();
}

/**
 * Reads trimmed text content from an XmlService element safely.
 *
 * @param {Object} element
 * @return {string}
 */
function getXmlText_(element) {
  if (!element || typeof element.getText !== "function") {
    return "";
  }
  return String(element.getText() || "").trim();
}

/**
 * Extracts a validated http(s) link from an RSS <item> or Atom <entry>.
 * Atom feeds prefer <link rel="alternate" href="..."> (or omitted rel, per RFC 4287);
 * RSS feeds use <link> text with an <atom:link rel="alternate" href="..."> fallback.
 *
 * @param {Object} entryElement
 * @param {boolean} isAtom
 * @return {string}
 */
function extractFeedItemLink_(entryElement, isAtom) {
  if (isAtom) {
    const atomLinks = findXmlChildren_(
      entryElement,
      "link",
      ATOM_NAMESPACE_URI_
    );
    const links =
      atomLinks.length > 0
        ? atomLinks
        : findXmlChildren_(entryElement, "link");

    let alternateUrl = "";
    let defaultRelUrl = "";
    let fallbackUrl = "";

    for (let i = 0; i < links.length; i++) {
      const linkEl = links[i];
      const rel = getXmlAttr_(linkEl, "rel").toLowerCase();
      const candidate =
        getXmlAttr_(linkEl, "href") || getXmlText_(linkEl);
      if (!isValidNewsHttpUrl_(candidate)) {
        continue;
      }
      const cleanCandidate = candidate.trim();
      if (rel === "alternate" && !alternateUrl) {
        alternateUrl = cleanCandidate;
        break;
      }
      if (!rel && !defaultRelUrl) {
        defaultRelUrl = cleanCandidate;
      }
      if (!fallbackUrl && rel !== "self") {
        fallbackUrl = cleanCandidate;
      }
    }

    return alternateUrl || defaultRelUrl || fallbackUrl;
  }

  const rssLinkEl = findFirstXmlChild_(entryElement, "link");
  const rssHref = rssLinkEl ? getXmlText_(rssLinkEl) || getXmlAttr_(rssLinkEl, "href") : "";
  if (isValidNewsHttpUrl_(rssHref)) {
    return rssHref.trim();
  }

  const atomAltLinks = findXmlChildren_(
    entryElement,
    "link",
    ATOM_NAMESPACE_URI_
  );
  for (let i = 0; i < atomAltLinks.length; i++) {
    const rel = getXmlAttr_(atomAltLinks[i], "rel").toLowerCase();
    if (rel && rel !== "alternate") {
      continue;
    }
    const href = getXmlAttr_(atomAltLinks[i], "href");
    if (isValidNewsHttpUrl_(href)) {
      return href.trim();
    }
  }

  return "";
}

/**
 * Parses an RFC 2822 or ISO 8601 feed timestamp into epoch milliseconds.
 * Returns null if missing or unparseable.
 *
 * @param {string} rawDateText
 * @return {number|null}
 */
function parseFeedDateMs_(rawDateText) {
  const trimmed = String(rawDateText || "").trim();
  if (!trimmed) {
    return null;
  }

  let ms = Date.parse(trimmed);
  if (isNaN(ms) && /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)) {
    ms = Date.parse(trimmed.replace(/\s+/, "T"));
  }

  return isNaN(ms) || !isFinite(ms) ? null : ms;
}

/**
 * Extracts publication timestamp in epoch milliseconds from an RSS/Atom entry,
 * checking pubDate, published, updated, and dc:date in priority order.
 *
 * @param {Object} entryElement
 * @return {number|null}
 */
function extractFeedItemPublishedMs_(entryElement) {
  const candidates = [
    findFirstXmlChild_(entryElement, "pubDate"),
    findFirstXmlChild_(entryElement, "published", ATOM_NAMESPACE_URI_),
    findFirstXmlChild_(entryElement, "published"),
    findFirstXmlChild_(entryElement, "updated", ATOM_NAMESPACE_URI_),
    findFirstXmlChild_(entryElement, "updated"),
    findFirstXmlChild_(entryElement, "date", DC_NAMESPACE_URI_),
  ];

  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    if (!el) {
      continue;
    }
    const parsedMs = parseFeedDateMs_(getXmlText_(el));
    if (parsedMs !== null) {
      return parsedMs;
    }
  }

  return null;
}

/**
 * Parses an RSS 2.0, RSS 1.0 (RDF), or Atom XML feed string into normalized items.
 *
 * @param {string} xmlText Raw XML feed content.
 * @param {string} sourceName Human-readable source label.
 * @return {Array<{
 *   title: string,
 *   url: string,
 *   source: string,
 *   publishedMs: number|null,
 *   publishedIso: string
 * }>}
 */
function parseFeedXml_(xmlText, sourceName) {
  const cleanedXml = sanitizeXmlProlog_(xmlText);
  if (!cleanedXml) {
    throw new Error("Empty XML feed response.");
  }

  let doc;
  try {
    doc = XmlService.parse(cleanedXml);
  } catch (err) {
    throw new Error(
      "XML parse failed: " + (err && err.message ? err.message : String(err))
    );
  }

  const root = doc && typeof doc.getRootElement === "function" ? doc.getRootElement() : null;
  if (!root) {
    throw new Error("Feed XML missing root element.");
  }

  const rootName = getXmlLocalName_(root);
  const rootNsUri = getXmlNamespaceUri_(root);
  const isAtom = rootName === "feed" || rootNsUri === ATOM_NAMESPACE_URI_;

  let entryElements = [];
  if (isAtom) {
    const atomEntries = findXmlChildren_(root, "entry", ATOM_NAMESPACE_URI_);
    entryElements =
      atomEntries.length > 0 ? atomEntries : findXmlChildren_(root, "entry");
  } else {
    const channelEl =
      findFirstXmlChild_(root, "channel") ||
      findFirstXmlChild_(root, "channel", RSS1_NAMESPACE_URI_);
    if (channelEl) {
      entryElements = findXmlChildren_(channelEl, "item");
    }
    if (entryElements.length === 0) {
      const rss1Items = findXmlChildren_(root, "item", RSS1_NAMESPACE_URI_);
      entryElements =
        rss1Items.length > 0 ? rss1Items : findXmlChildren_(root, "item");
    }
  }

  const items = [];
  const label = String(sourceName || "").trim() || "RSS";

  for (let i = 0; i < entryElements.length; i++) {
    const entry = entryElements[i];
    const titleEl = isAtom
      ? findFirstXmlChild_(entry, "title", ATOM_NAMESPACE_URI_) ||
        findFirstXmlChild_(entry, "title")
      : findFirstXmlChild_(entry, "title") ||
        findFirstXmlChild_(entry, "title", DC_NAMESPACE_URI_);

    const title = cleanNewsText_(getXmlText_(titleEl));
    const url = extractFeedItemLink_(entry, isAtom);

    if (!title || !url) {
      continue;
    }

    const publishedMs = extractFeedItemPublishedMs_(entry);
    items.push({
      title: title,
      url: url,
      source: label,
      publishedMs: publishedMs,
      publishedIso:
        publishedMs !== null ? new Date(publishedMs).toISOString() : "",
    });
  }

  return items;
}

/**
 * Tokenizes a headline into unique normalized alphanumeric words (supporting
 * Turkish characters) for Jaccard near-duplicate detection.
 *
 * @param {string} title
 * @return {string[]}
 */
function tokenizeHeadline_(title) {
  const normalized = normalizeMatchText_(title);
  if (!normalized) {
    return [];
  }
  const parts = normalized.replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/);
  const seen = {};
  const tokens = [];
  for (let i = 0; i < parts.length; i++) {
    const token = parts[i];
    if (token && !seen[token]) {
      seen[token] = true;
      tokens.push(token);
    }
  }
  return tokens;
}

/**
 * Computes Jaccard similarity (|A ∩ B| / |A ∪ B|) between two unique token lists.
 *
 * @param {string[]} tokensA
 * @param {string[]} tokensB
 * @return {number}
 */
function computeTokenJaccard_(tokensA, tokensB) {
  if (!tokensA.length || !tokensB.length) {
    return 0;
  }
  const lookupA = {};
  for (let i = 0; i < tokensA.length; i++) {
    lookupA[tokensA[i]] = true;
  }
  let intersection = 0;
  for (let j = 0; j < tokensB.length; j++) {
    if (lookupA[tokensB[j]]) {
      intersection++;
    }
  }
  const union = tokensA.length + tokensB.length - intersection;
  return union > 0 ? intersection / union : 0;
}

/**
 * Deduplicates newest-first sorted news items by exact URL and headline token
 * Jaccard similarity (>= NEWS_DEDUP_JACCARD_THRESHOLD_).
 *
 * @param {Array<Object>} sortedItems
 * @return {Array<Object>}
 */
function deduplicateCategoryNews_(sortedItems) {
  const kept = [];
  const seenUrls = {};
  const keptTokenSets = [];

  for (let i = 0; i < sortedItems.length; i++) {
    const candidate = sortedItems[i];
    const urlKey = String(candidate.url || "").trim();
    if (!urlKey || seenUrls[urlKey]) {
      continue;
    }

    const candidateTokens = tokenizeHeadline_(candidate.title);
    let isDuplicate = false;
    for (let j = 0; j < keptTokenSets.length; j++) {
      if (
        computeTokenJaccard_(candidateTokens, keptTokenSets[j]) >=
        NEWS_DEDUP_JACCARD_THRESHOLD_
      ) {
        isDuplicate = true;
        break;
      }
    }

    if (isDuplicate) {
      continue;
    }

    seenUrls[urlKey] = true;
    keptTokenSets.push(candidateTokens);
    kept.push(candidate);
  }

  return kept;
}

/**
 * Fetches and parses a single public RSS/Atom feed using UrlFetchApp.
 *
 * @param {{name: string, url: string}} feed
 * @return {Array<Object>}
 */
function fetchSingleNewsFeed_(feed) {
  const url = feed && typeof feed.url === "string" ? feed.url.trim() : "";
  if (!isValidNewsHttpUrl_(url)) {
    throw new Error("Invalid feed URL");
  }

  const response = UrlFetchApp.fetch(url, {
    method: "get",
    muteHttpExceptions: true,
    followRedirects: true,
    headers: {
      Accept:
        "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      "User-Agent": "JarvisOS-NewsDigest/2.0",
    },
  });

  const statusCode = response.getResponseCode();
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error("HTTP " + statusCode);
  }

  const body = response.getContentText() || "";
  return parseFeedXml_(body, feed.name || extractFeedNameFallback_(url));
}

/**
 * Fetches curated public RSS/Atom feeds across all 5 digest categories,
 * filters to the past 7 days, deduplicates similar headlines, sorts newest-first,
 * and returns top 4 items per category alongside isolated per-feed errors.
 *
 * @param {Date=} referenceDate Optional reference date (defaults to now).
 * @return {{
 *   categories: Array<{
 *     name: string,
 *     items: Array<{
 *       title: string,
 *       url: string,
 *       source: string,
 *       publishedMs: number,
 *       publishedIso: string
 *     }>
 *   }>,
 *   errors: string[]
 * }}
 */
function fetchWeekendNewsDigest(referenceDate) {
  const now = resolveDate_(referenceDate);
  const nowMs = now.getTime();
  const cutoffMs = nowMs - NEWS_LOOKBACK_DAYS_ * DAY_MS_;
  const maxFutureMs = nowMs + NEWS_FUTURE_SKEW_MS_;
  const feedsByCategory = resolveNewsFeeds_();

  const categories = [];
  const errors = [];

  for (let c = 0; c < NEWS_CATEGORY_ORDER_.length; c++) {
    const categoryName = NEWS_CATEGORY_ORDER_[c];
    const feeds = feedsByCategory[categoryName] || [];
    const candidates = [];
    let orderCounter = 0;

    for (let f = 0; f < feeds.length; f++) {
      const feed = feeds[f];
      const feedLabel =
        (feed && feed.name) ||
        extractFeedNameFallback_(feed && feed.url);

      try {
        const parsedItems = fetchSingleNewsFeed_(feed);
        let feedHasTimestamps = false;
        for (let i = 0; i < parsedItems.length; i++) {
          if (parsedItems[i].publishedMs !== null) {
            feedHasTimestamps = true;
            break;
          }
        }

        let undatedCount = 0;
        for (let i = 0; i < parsedItems.length; i++) {
          const item = parsedItems[i];
          if (feedHasTimestamps) {
            if (
              item.publishedMs === null ||
              item.publishedMs < cutoffMs ||
              item.publishedMs > maxFutureMs
            ) {
              continue;
            }
          } else {
            if (undatedCount >= NEWS_MAX_ITEMS_PER_CATEGORY_) {
              break;
            }
            undatedCount++;
          }

          candidates.push({
            title: item.title,
            url: item.url,
            source: item.source,
            publishedMs: item.publishedMs !== null ? item.publishedMs : 0,
            publishedIso: item.publishedIso || "",
            isDated: item.publishedMs !== null,
            orderIndex: orderCounter++,
          });
        }
      } catch (err) {
        const detail = err && err.message ? err.message : String(err);
        errors.push(categoryName + " / " + feedLabel + ": " + detail);
      }
    }

    candidates.sort(function (a, b) {
      if (a.isDated !== b.isDated) {
        return a.isDated ? -1 : 1;
      }
      if (b.publishedMs !== a.publishedMs) {
        return b.publishedMs - a.publishedMs;
      }
      return a.orderIndex - b.orderIndex;
    });

    const uniqueItems = deduplicateCategoryNews_(candidates).slice(
      0,
      NEWS_MAX_ITEMS_PER_CATEGORY_
    );

    const publicItems = uniqueItems.map(function (item) {
      return {
        title: item.title,
        url: item.url,
        source: item.source,
        publishedMs: item.publishedMs,
        publishedIso: item.publishedIso,
      };
    });

    categories.push({
      name: categoryName,
      items: publicItems,
    });
  }

  return {
    categories: categories,
    errors: errors,
  };
}
