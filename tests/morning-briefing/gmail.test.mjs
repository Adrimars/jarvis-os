import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const GAS_DIR = path.resolve(process.cwd(), "cloud", "morning-briefing");
const GMAIL_CLIENT_TEST_FILES = ["Config.gs", "GmailClient.gs"];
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

function createMockMessage({
  id = "msg-1",
  from = "Sender <sender@example.com>",
  subject = "Hello",
  plainBody = "Body text",
  date = new Date("2026-12-15T10:15:00+03:00"),
  unread = true,
  starred = false,
  important = false,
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
    isImportant: () => important,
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

function createMockThread({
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

function createGmailGasContext({
  properties = {},
  threads = [],
  files = GMAIL_CLIENT_TEST_FILES,
  fetchHandler = null,
  gmailSearchThrows = null,
  existingTriggers = [],
} = {}) {
  const logs = [];
  const searchCalls = [];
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
    searchCalls,
    fetchCalls,
    createdTriggers,
    deletedTriggers,
  };
}

test("loadConfig parses Gmail alert senders, keywords, and interval with safe defaults", () => {
  const { context: defaultCtx } = createGmailGasContext();
  const defaultCfg = defaultCtx.loadConfig();

  assert.deepEqual(Array.from(defaultCfg.gmailAlertSenders), []);
  assert.equal(defaultCfg.gmailAlertIntervalMinutes, 15);
  assert.equal(defaultCfg.gmailAlertKeywords.includes("mülakat"), true);
  assert.equal(defaultCfg.gmailAlertKeywords.includes("sınav"), true);
  assert.equal(defaultCfg.gmailAlertKeywords.includes("urgent"), true);

  const { context: customCtx } = createGmailGasContext({
    properties: {
      GMAIL_ALERT_SENDERS:
        " Advisor@University.Edu , @company.example , university.edu , advisor@university.edu ",
      GMAIL_ALERT_KEYWORDS: " Burs , Fatura , burs ",
      GMAIL_ALERT_INTERVAL_MINUTES: "10",
    },
  });
  const customCfg = customCtx.loadConfig();

  assert.deepEqual(Array.from(customCfg.gmailAlertSenders), [
    "advisor@university.edu",
    "@company.example",
    "university.edu",
  ]);
  assert.deepEqual(Array.from(customCfg.gmailAlertKeywords), [
    "burs",
    "fatura",
  ]);
  assert.equal(customCfg.gmailAlertIntervalMinutes, 10);

  const { context: badIntervalCtx } = createGmailGasContext({
    properties: { GMAIL_ALERT_INTERVAL_MINUTES: "0" },
  });
  assert.equal(badIntervalCtx.loadConfig().gmailAlertIntervalMinutes, 15);
});

test("fetchUrgentEmails matches VIP senders, urgent keywords (including Turkish uppercase), starred/important, and avoids partial-word false positives", () => {
  const threads = [
    createMockThread({
      id: "t-vip",
      messages: [
        createMockMessage({
          id: "m-vip",
          from: "Career Office <recruiting@sub.acme-careers.example>",
          subject: "Schedule update",
          plainBody: "Please review the attached calendar.",
          date: new Date("2026-12-15T11:00:00+03:00"),
        }),
      ],
    }),
    createMockThread({
      id: "t-keyword-tr",
      messages: [
        createMockMessage({
          id: "m-keyword-tr",
          from: "Student Affairs <duyuru@example.edu>",
          subject: "VİZE SINAVI YERLERİ AÇIKLANDI",
          plainBody: "Salon bilgisi ektedir.",
          date: new Date("2026-12-15T12:00:00+03:00"),
        }),
      ],
    }),
    createMockThread({
      id: "t-starred",
      starred: true,
      messages: [
        createMockMessage({
          id: "m-starred",
          from: "Teammate <peer@example.org>",
          subject: "Notes",
          plainBody: "Draft ready.",
          starred: true,
          date: new Date("2026-12-15T09:00:00+03:00"),
        }),
      ],
    }),
    createMockThread({
      id: "t-false-positive",
      messages: [
        createMockMessage({
          id: "m-false-positive",
          from: "Docs <docs@example.org>",
          subject: "For example: how to facilitate onboarding",
          plainBody: "This example will facilitate your setup.",
          date: new Date("2026-12-15T13:00:00+03:00"),
        }),
      ],
    }),
  ];

  const { context, searchCalls } = createGmailGasContext({
    properties: {
      GMAIL_ALERT_SENDERS: "acme-careers.example, vip@exact.example",
    },
    threads,
  });

  const config = context.loadConfig();
  const urgent = Array.from(context.fetchUrgentEmails(config));

  assert.equal(searchCalls.length, 1);
  assert.equal(searchCalls[0].max, 30);
  assert.match(searchCalls[0].query, /is:unread newer_than:1d/);

  assert.deepEqual(
    urgent.map((e) => e.id),
    ["m-keyword-tr", "m-vip", "m-starred"]
  );
  assert.equal(urgent[0].reasons.includes("keyword:sınav"), true);
  assert.equal(urgent[0].timeLabelTrt, "15.12 12:00");
  assert.equal(urgent[1].reasons.includes("vip"), true);
  assert.equal(urgent[2].reasons.includes("starred"), true);
});

test("fetchUrgentEmails excludes bulk newsletters (List-Unsubscribe), promotions, social, and caps at 30 threads", () => {
  const bulkAndPromoThreads = [
    createMockThread({
      id: "t-unsub",
      important: true,
      messages: [
        createMockMessage({
          id: "m-unsub",
          from: "Promo <deals@shop.example>",
          subject: "URGENT: Interview prep sale deadline tonight!",
          headers: { "List-Unsubscribe": "<mailto:unsub@shop.example>" },
        }),
      ],
    }),
    createMockThread({
      id: "t-promo-label",
      labels: ["category:promotions"],
      messages: [
        createMockMessage({
          id: "m-promo-label",
          subject: "Urgent internship offer",
        }),
      ],
    }),
    createMockThread({
      id: "t-social-label",
      labels: ["CATEGORY_SOCIAL"],
      messages: [
        createMockMessage({
          id: "m-social-label",
          subject: "Important social notification",
        }),
      ],
    }),
  ];

  // Add 32 matching unread threads to verify 30-thread cap.
  for (let i = 0; i < 32; i++) {
    bulkAndPromoThreads.push(
      createMockThread({
        id: `t-cap-${i}`,
        important: true,
        messages: [
          createMockMessage({
            id: `m-cap-${i}`,
            subject: `Urgent item ${i}`,
            date: new Date(Date.UTC(2026, 11, 15, 10, i)),
          }),
        ],
      })
    );
  }

  const { context } = createGmailGasContext({ threads: bulkAndPromoThreads });
  const urgent = Array.from(context.fetchUrgentEmails(context.loadConfig()));

  assert.equal(urgent.some((e) => e.id === "m-unsub"), false);
  assert.equal(urgent.some((e) => e.id === "m-promo-label"), false);
  assert.equal(urgent.some((e) => e.id === "m-social-label"), false);
  // First 3 threads were excluded; out of 30 threads fetched, 27 remain.
  assert.equal(urgent.length, 27);
});

test("filterUnalertedEmails deduplicates and maintains a max-100 ALERTED_GMAIL_IDS ring buffer", () => {
  const seedIds = Array.from({ length: 98 }, (_, i) => `old-${i}`);
  const { context, store } = createGmailGasContext({
    properties: {
      ALERTED_GMAIL_IDS: JSON.stringify(seedIds),
    },
  });

  const batch1 = [
    { id: "old-50", subject: "Already alerted" },
    { id: "new-1", subject: "First new" },
    { id: "new-2", subject: "Second new" },
    { id: "new-2", subject: "Duplicate inside same batch" },
    { id: "new-3", subject: "Third new" },
  ];

  const firstPass = Array.from(context.filterUnalertedEmails(batch1));
  assert.deepEqual(
    firstPass.map((e) => e.id),
    ["new-1", "new-2", "new-3"]
  );

  const secondPass = Array.from(context.filterUnalertedEmails(batch1));
  assert.deepEqual(secondPass, []);

  const persisted = JSON.parse(store.ALERTED_GMAIL_IDS);
  assert.equal(persisted.length, 100);
  // 98 + 3 = 101 -> oldest entry ("old-0") evicted.
  assert.equal(persisted[0], "old-1");
  assert.equal(persisted[persisted.length - 1], "new-3");
});

test("formatUrgentEmailAlert and formatUrgentEmailsSection_ escape HTML and render Turkish summary cleanly", () => {
  const { context } = createGmailGasContext({ files: ALL_GAS_FILES });

  const sampleEmails = [
    {
      id: "m-fmt-1",
      senderName: "Prof. <Test>",
      senderEmail: "prof@example.edu",
      subject: "Exam & Deadline <Urgent>",
      snippet: "Bring ID card & calculator.",
      timeLabelTrt: "15.12 14:30",
      reasons: ["vip", "keyword:exam"],
      permalink: "https://mail.google.com/mail/u/0/#inbox/t-1",
    },
  ];

  const alertHtml = context.formatUrgentEmailAlert(sampleEmails);
  assert.equal(alertHtml.includes("🚨 <b>Acil E-posta Uyarısı</b>"), true);
  assert.equal(alertHtml.includes("Exam &amp; Deadline &lt;Urgent&gt;"), true);
  assert.equal(alertHtml.includes("Prof. &lt;Test&gt; (prof@example.edu)"), true);
  assert.equal(alertHtml.includes("15.12 14:30 TRT"), true);
  assert.equal(alertHtml.includes("Bring ID card &amp; calculator."), true);
  assert.equal(alertHtml.includes("[VIP, exam]"), true);

  const emptySection = context.formatUrgentEmailsSection_([]);
  assert.equal(emptySection.includes("📩 <b>Okunmamış Acil E-postalar</b>"), true);
  assert.equal(
    emptySection.includes("Son 24 saatte okunmamış acil e-posta yok."),
    true
  );

  const errorSection = context.formatUrgentEmailsSection_(null);
  assert.equal(errorSection.includes("Gmail verisi alınamadı"), true);
});

test("testUrgentEmailCheckNow sends an instant Telegram ping once and sends zero duplicates on immediate second run", () => {
  const sentMessages = [];
  const threads = [
    createMockThread({
      id: "t-instant",
      messages: [
        createMockMessage({
          id: "m-instant-1",
          from: "Talent Team <talent@vip-company.example>",
          subject: "Interview Invitation",
          plainBody: "Can we meet tomorrow at 10:00?",
          date: new Date("2026-12-15T14:00:00+03:00"),
        }),
      ],
    }),
  ];

  const { context, store } = createGmailGasContext({
    files: ALL_GAS_FILES,
    properties: { GMAIL_ALERT_SENDERS: "vip-company.example" },
    threads,
    fetchHandler(url, options) {
      assert.match(url, /^https:\/\/api\.telegram\.org\//);
      sentMessages.push(JSON.parse(options.payload).text);
      return { status: 200, body: { ok: true, result: { message_id: 42 } } };
    },
  });

  const firstRun = context.testUrgentEmailCheckNow();
  assert.equal(firstRun.alertedCount, 1);
  assert.equal(firstRun.chunksSent, 1);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].includes("🚨 <b>Acil E-posta Uyarısı</b>"), true);
  assert.equal(sentMessages[0].includes("Interview Invitation"), true);
  assert.deepEqual(JSON.parse(store.ALERTED_GMAIL_IDS), ["m-instant-1"]);

  const secondRun = context.testUrgentEmailCheckNow();
  assert.equal(secondRun.alertedCount, 0);
  assert.equal(secondRun.chunksSent, 0);
  assert.equal(sentMessages.length, 1);
});

test("checkUrgentEmails rolls back ALERTED_GMAIL_IDS if Telegram delivery fails", () => {
  const threads = [
    createMockThread({
      id: "t-fail",
      messages: [
        createMockMessage({
          id: "m-fail-1",
          subject: "Acil duyuru",
          plainBody: "Lütfen kontrol edin.",
        }),
      ],
    }),
  ];

  const { context, store } = createGmailGasContext({
    files: ALL_GAS_FILES,
    threads,
    fetchHandler() {
      return { status: 502, body: { ok: false, description: "Bad Gateway" } };
    },
  });

  assert.throws(() => context.checkUrgentEmails(), /Bad Gateway/);
  assert.equal(store.ALERTED_GMAIL_IDS, undefined);
});

test("setupTriggers idempotently deletes existing managed triggers and installs 4 triggers with configured Gmail interval", () => {
  const existingTriggers = [
    { getHandlerFunction: () => "sendMorningBriefing" },
    { getHandlerFunction: () => "sendWeeklyReviewPrompt" },
    { getHandlerFunction: () => "checkUrgentEmails" },
    { getHandlerFunction: () => "sendWeekendNewsDigest" },
    { getHandlerFunction: () => "unrelatedOtherHandler" },
  ];

  const { context, createdTriggers, deletedTriggers } = createGmailGasContext({
    files: ALL_GAS_FILES,
    properties: { GMAIL_ALERT_INTERVAL_MINUTES: "10" },
    existingTriggers,
  });

  const summary = context.setupTriggers();
  assert.equal(summary.deleted, 4);
  assert.equal(summary.created, 4);
  assert.equal(summary.gmailIntervalMinutes, 10);
  assert.equal(deletedTriggers.length, 4);
  assert.equal(createdTriggers.length, 4);

  const gmailTrigger = createdTriggers.find(
    (t) => t.handlerFunction === "checkUrgentEmails"
  );
  assert.ok(gmailTrigger);
  assert.equal(gmailTrigger.everyMinutes, 10);

  const weekendTrigger = createdTriggers.find(
    (t) => t.handlerFunction === "sendWeekendNewsDigest"
  );
  assert.ok(weekendTrigger);
  assert.equal(weekendTrigger.onWeekDay, "SATURDAY");
  assert.equal(weekendTrigger.atHour, 10);
  assert.equal(weekendTrigger.inTimezone, "Europe/Istanbul");
});

test("sendMorningBriefing includes unread urgent Gmail summary even if already alerted and isolates Gmail failures", () => {
  const telegramPayloads = [];
  const threads = [
    createMockThread({
      id: "t-morning",
      messages: [
        createMockMessage({
          id: "m-already-alerted",
          from: "Department <dept@example.edu>",
          subject: "Deadline reminder",
          plainBody: "Submit before 17:00.",
          date: new Date("2026-12-15T07:30:00+03:00"),
        }),
      ],
    }),
  ];

  // 1. Happy path: already-alerted unread urgent email still appears in morning summary.
  const { context: okCtx } = createGmailGasContext({
    files: ALL_GAS_FILES,
    properties: { ALERTED_GMAIL_IDS: JSON.stringify(["m-already-alerted"]) },
    threads,
    fetchHandler(url, options) {
      if (url.startsWith("https://api.notion.com/v1/databases/")) {
        return { status: 200, body: { results: [], has_more: false } };
      }
      if (url.startsWith("https://api.telegram.org/")) {
        telegramPayloads.push(JSON.parse(options.payload).text);
        return { status: 200, body: { ok: true, result: { message_id: 1 } } };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const okRes = okCtx.sendMorningBriefing(
    new Date("2026-12-15T08:00:00+03:00")
  );
  assert.equal(okRes.errors.length, 0);
  assert.equal(telegramPayloads.length, 1);
  assert.equal(
    telegramPayloads[0].includes("📩 <b>Okunmamış Acil E-postalar</b>"),
    true
  );
  assert.equal(telegramPayloads[0].includes("Deadline reminder"), true);

  // 2. Failure path: GmailApp.search throws, remaining sections still deliver.
  const errorPayloads = [];
  const { context: errCtx } = createGmailGasContext({
    files: ALL_GAS_FILES,
    gmailSearchThrows: new Error("GmailApp permission denied"),
    fetchHandler(url, options) {
      if (url.startsWith("https://api.notion.com/v1/databases/")) {
        return { status: 200, body: { results: [], has_more: false } };
      }
      if (url.startsWith("https://api.telegram.org/")) {
        errorPayloads.push(JSON.parse(options.payload).text);
        return { status: 200, body: { ok: true, result: { message_id: 2 } } };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const errRes = errCtx.sendMorningBriefing(
    new Date("2026-12-15T08:00:00+03:00")
  );
  assert.equal(errRes.chunksSent, 1);
  assert.equal(errRes.errors.length, 1);
  assert.match(errRes.errors[0], /^Gmail:/);
  assert.equal(errorPayloads[0].includes("📅 <b>Bugünün Takvimi</b>"), true);
  assert.equal(errorPayloads[0].includes("Gmail verisi alınamadı"), true);
  assert.equal(errorPayloads[0].includes("⚠️ <b>Sistem Notu</b>"), true);
});

