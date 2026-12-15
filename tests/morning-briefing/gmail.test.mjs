import test from "node:test";
import assert from "node:assert/strict";
import {
  ALL_GAS_FILES,
  createGasContext,
  createMockMessage,
  createMockThread,
} from "./_helpers.mjs";

const GMAIL_CLIENT_TEST_FILES = ["Config.gs", "GmailClient.gs"];

test("loadConfig parses Gmail alert flags, senders, keywords, and interval with safe defaults", () => {
  const { context: defaultCtx } = createGasContext({
    files: GMAIL_CLIENT_TEST_FILES,
  });
  const defaultCfg = defaultCtx.loadConfig();

  assert.equal(defaultCfg.gmailAlertEnabled, true);
  assert.equal(defaultCfg.gmailAlertIncludeImportant, false);
  assert.deepEqual(Array.from(defaultCfg.gmailAlertSenders), []);
  assert.equal(defaultCfg.gmailAlertIntervalMinutes, 15);
  assert.equal(defaultCfg.gmailAlertKeywords.includes("mülakat"), true);
  assert.equal(defaultCfg.gmailAlertKeywords.includes("sınav"), true);
  assert.equal(defaultCfg.gmailAlertKeywords.includes("urgent"), true);

  const { context: customCtx } = createGasContext({
    files: GMAIL_CLIENT_TEST_FILES,
    properties: {
      GMAIL_ALERT_ENABLED: "false",
      GMAIL_ALERT_INCLUDE_IMPORTANT: "true",
      GMAIL_ALERT_SENDERS:
        " Advisor@University.Edu , @company.example , university.edu , advisor@university.edu ",
      GMAIL_ALERT_KEYWORDS: " Burs , Fatura , burs ",
      GMAIL_ALERT_INTERVAL_MINUTES: "10",
    },
  });
  const customCfg = customCtx.loadConfig();

  assert.equal(customCfg.gmailAlertEnabled, false);
  assert.equal(customCfg.gmailAlertIncludeImportant, true);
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

  const { context: badIntervalCtx } = createGasContext({
    files: GMAIL_CLIENT_TEST_FILES,
    properties: { GMAIL_ALERT_INTERVAL_MINUTES: "0" },
  });
  assert.equal(badIntervalCtx.loadConfig().gmailAlertIntervalMinutes, 15);
});

test("fetchUrgentEmails matches VIP senders, Turkish uppercase & ASCII keywords, starred, and avoids partial-word false positives", () => {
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
      id: "t-keyword-ascii",
      messages: [
        createMockMessage({
          id: "m-keyword-ascii",
          from: "HR <hr@example.com>",
          subject: "Mulakat daveti - Yaz Staji",
          plainBody: "Saat 14:00 uygunsa goruselim.",
          date: new Date("2026-12-15T11:30:00+03:00"),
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
      id: "t-important-only",
      important: true,
      messages: [
        createMockMessage({
          id: "m-important-only",
          from: "Routine <noreply@service.example>",
          subject: "Weekly account receipt",
          plainBody: "Your monthly statement is ready to download.",
          date: new Date("2026-12-15T12:30:00+03:00"),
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

  const { context, searchCalls } = createGasContext({
    files: GMAIL_CLIENT_TEST_FILES,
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

  // isImportant alone is NOT included by default (reduces ML false-positive noise).
  assert.deepEqual(
    urgent.map((e) => e.id),
    ["m-keyword-tr", "m-keyword-ascii", "m-vip", "m-starred"]
  );
  assert.equal(urgent[0].reasons.includes("keyword:sınav"), true);
  assert.equal(urgent[0].timeLabelTrt, "15.12 12:00");
  assert.equal(urgent[1].reasons.includes("keyword:mülakat"), true);
  assert.equal(urgent[1].reasons.includes("keyword:staj"), true);
  assert.equal(urgent[2].reasons.includes("vip"), true);
  assert.equal(urgent[3].reasons.includes("starred"), true);

  // When GMAIL_ALERT_INCLUDE_IMPORTANT=true, important threads are included.
  const { context: optInCtx } = createGasContext({
    files: GMAIL_CLIENT_TEST_FILES,
    properties: {
      GMAIL_ALERT_SENDERS: "acme-careers.example",
      GMAIL_ALERT_INCLUDE_IMPORTANT: "true",
    },
    threads,
  });
  const optInUrgent = Array.from(
    optInCtx.fetchUrgentEmails(optInCtx.loadConfig())
  );
  assert.equal(
    optInUrgent.some((e) => e.id === "m-important-only"),
    true
  );
});

test("fetchUrgentEmails allows VIP and starred emails to bypass List-Unsubscribe while excluding non-VIP bulk/promotions/social and capping at 30 threads", () => {
  const threads = [
    createMockThread({
      id: "t-vip-ats",
      messages: [
        createMockMessage({
          id: "m-vip-ats",
          from: "Greenhouse <no-reply@ats.acme-careers.example>",
          subject: "Technical Interview Schedule",
          headers: { "List-Unsubscribe": "<mailto:unsub@ats.acme-careers.example>" },
          date: new Date("2026-12-15T14:00:00+03:00"),
        }),
      ],
    }),
    createMockThread({
      id: "t-starred-unsub",
      starred: true,
      messages: [
        createMockMessage({
          id: "m-starred-unsub",
          from: "University OBS <obs@uni.example>",
          subject: "Final Exam Room List",
          starred: true,
          headers: { "List-Unsubscribe": "<https://uni.example/unsub>" },
          date: new Date("2026-12-15T13:50:00+03:00"),
        }),
      ],
    }),
    createMockThread({
      id: "t-unsub",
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
          subject: "Urgent social notification",
        }),
      ],
    }),
  ];

  // Add 30 matching unread threads to verify 30-thread cap.
  for (let i = 0; i < 30; i++) {
    threads.push(
      createMockThread({
        id: `t-cap-${i}`,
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

  const { context } = createGasContext({
    files: GMAIL_CLIENT_TEST_FILES,
    properties: { GMAIL_ALERT_SENDERS: "acme-careers.example" },
    threads,
  });
  const urgent = Array.from(context.fetchUrgentEmails(context.loadConfig()));

  assert.equal(urgent.some((e) => e.id === "m-vip-ats"), true);
  assert.equal(urgent.some((e) => e.id === "m-starred-unsub"), true);
  assert.equal(urgent.some((e) => e.id === "m-unsub"), false);
  assert.equal(urgent.some((e) => e.id === "m-promo-label"), false);
  assert.equal(urgent.some((e) => e.id === "m-social-label"), false);
  // First 5 threads: 2 kept (VIP + starred) + 3 excluded; out of 30 threads fetched, 27 remain.
  assert.equal(urgent.length, 27);
});

test("filterUnalertedEmails deduplicates and maintains a max-100 ALERTED_GMAIL_IDS ring buffer", () => {
  const seedIds = Array.from({ length: 98 }, (_, i) => `old-${i}`);
  const { context, store } = createGasContext({
    files: GMAIL_CLIENT_TEST_FILES,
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
  const { context } = createGasContext({ files: ALL_GAS_FILES });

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

test("testUrgentEmailCheckNow acquires lock, commits ALERTED_GMAIL_IDS after delivery, and sends zero duplicates on immediate second run", () => {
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

  const { context, store, lockEvents } = createGasContext({
    files: ALL_GAS_FILES,
    properties: { GMAIL_ALERT_SENDERS: "vip-company.example" },
    threads,
    fetchHandler(url, options) {
      assert.match(url, /^https:\/\/api\.telegram\.org\//);
      // Commit-after-send invariant: ALERTED_GMAIL_IDS is not written yet during Telegram send.
      assert.equal(store.ALERTED_GMAIL_IDS, undefined);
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
  assert.equal(lockEvents.some((e) => e.action === "tryLock"), true);
  assert.equal(lockEvents.some((e) => e.action === "releaseLock"), true);

  const secondRun = context.testUrgentEmailCheckNow();
  assert.equal(secondRun.alertedCount, 0);
  assert.equal(secondRun.chunksSent, 0);
  assert.equal(sentMessages.length, 1);
});

test("checkUrgentEmails never mutates ALERTED_GMAIL_IDS on Telegram failure and respects disabled/locked states", () => {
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

  const { context, store, propertyWrites } = createGasContext({
    files: ALL_GAS_FILES,
    threads,
    fetchHandler() {
      return { status: 502, body: { ok: false, description: "Bad Gateway" } };
    },
  });

  assert.throws(() => context.checkUrgentEmails(), /Bad Gateway/);
  assert.equal(store.ALERTED_GMAIL_IDS, undefined);
  assert.equal(propertyWrites.length, 0);

  // Disabled via GMAIL_ALERT_ENABLED=false skips cleanly.
  const { context: disabledCtx, searchCalls } = createGasContext({
    files: ALL_GAS_FILES,
    properties: { GMAIL_ALERT_ENABLED: "false" },
    threads,
  });
  const skippedDisabled = disabledCtx.checkUrgentEmails();
  assert.equal(skippedDisabled.skipped, true);
  assert.equal(skippedDisabled.alertedCount, 0);
  assert.equal(searchCalls.length, 0);

  // Busy script lock skips cleanly without searching Gmail.
  const { context: lockedCtx, searchCalls: lockedSearches } = createGasContext({
    files: ALL_GAS_FILES,
    threads,
    lockAcquired: false,
  });
  const skippedLocked = lockedCtx.checkUrgentEmails();
  assert.equal(skippedLocked.skipped, true);
  assert.equal(lockedSearches.length, 0);
});

test("sendMorningBriefing includes unread urgent Gmail summary even if already alerted, supports disabling Gmail, and isolates Gmail failures", () => {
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
  const { context: okCtx } = createGasContext({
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

  // 2. Disabled path: GMAIL_ALERT_ENABLED=false omits Gmail section without calling GmailApp.search.
  const disabledPayloads = [];
  const { context: disabledCtx, searchCalls } = createGasContext({
    files: ALL_GAS_FILES,
    properties: { GMAIL_ALERT_ENABLED: "false" },
    threads,
    fetchHandler(url, options) {
      if (url.startsWith("https://api.notion.com/v1/databases/")) {
        return { status: 200, body: { results: [], has_more: false } };
      }
      if (url.startsWith("https://api.telegram.org/")) {
        disabledPayloads.push(JSON.parse(options.payload).text);
        return { status: 200, body: { ok: true, result: { message_id: 3 } } };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });
  disabledCtx.sendMorningBriefing(new Date("2026-12-15T08:00:00+03:00"));
  assert.equal(searchCalls.length, 0);
  assert.equal(disabledPayloads[0].includes("Okunmamış Acil E-postalar"), false);

  // 3. Failure path: GmailApp.search throws, remaining sections still deliver.
  const errorPayloads = [];
  const { context: errCtx } = createGasContext({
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
