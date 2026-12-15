import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const GAS_DIR = path.resolve(process.cwd(), "cloud", "morning-briefing");
const GAS_FILES = [
  "Config.gs",
  "NotionClient.gs",
  "LinearClient.gs",
  "CalendarClient.gs",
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

function createGasContext({
  properties = {},
  fetchHandler = null,
  calendarEvents = [],
} = {}) {
  const logs = [];
  const fetchCalls = [];

  const baseProps = {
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
            return { ...baseProps };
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
            return calendarEvents;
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
      WeekDay: { SUNDAY: "SUNDAY" },
      getProjectTriggers() {
        return [];
      },
    },
  };

  const context = vm.createContext(sandbox);
  for (const file of GAS_FILES) {
    const fullPath = path.join(GAS_DIR, file);
    const code = fs.readFileSync(fullPath, "utf8");
    vm.runInContext(code, context, { filename: fullPath });
  }

  return { context, logs, fetchCalls };
}

test("loadConfig keeps Linear disabled when LINEAR_API_KEY is omitted or blank", () => {
  const { context } = createGasContext({
    properties: { LINEAR_API_KEY: "   " },
  });

  const config = context.loadConfig();
  assert.equal(config.linearEnabled, false);
  assert.equal(config.linearApiKey, "");
  assert.equal(config.linearLookaheadDays, 3);
});

test("loadConfig reads LINEAR_API_KEY and parses LINEAR_LOOKAHEAD_DAYS with fallback", () => {
  const { context: customCtx } = createGasContext({
    properties: {
      LINEAR_API_KEY: " lin_api_test_123 ",
      LINEAR_LOOKAHEAD_DAYS: "5",
    },
  });
  const customCfg = customCtx.loadConfig();
  assert.equal(customCfg.linearEnabled, true);
  assert.equal(customCfg.linearApiKey, "lin_api_test_123");
  assert.equal(customCfg.linearLookaheadDays, 5);

  const { context: zeroCtx } = createGasContext({
    properties: {
      LINEAR_API_KEY: "lin_api_test_123",
      LINEAR_LOOKAHEAD_DAYS: "0",
    },
  });
  assert.equal(zeroCtx.loadConfig().linearLookaheadDays, 0);

  const { context: invalidCtx } = createGasContext({
    properties: {
      LINEAR_API_KEY: "lin_api_test_123",
      LINEAR_LOOKAHEAD_DAYS: "-2",
    },
  });
  assert.equal(invalidCtx.loadConfig().linearLookaheadDays, 3);
});

test("fetchDueLinearIssues returns [] without network calls when Linear is disabled", () => {
  const { context, fetchCalls } = createGasContext();
  const config = context.loadConfig();

  const issues = context.fetchDueLinearIssues(config, "2026-12-15");
  assert.deepEqual(Array.from(issues), []);
  assert.equal(fetchCalls.length, 0);
});

test("fetchDueLinearIssues queries read-only GraphQL, normalizes fields, paginates, and sorts overdue-first then dueDate then priority", () => {
  const { context, fetchCalls } = createGasContext({
    properties: {
      LINEAR_API_KEY: "lin_api_secret_key",
      LINEAR_LOOKAHEAD_DAYS: "3",
    },
    fetchHandler(url, options) {
      assert.equal(url, "https://api.linear.app/graphql");
      assert.equal(options.method, "post");
      assert.equal(options.muteHttpExceptions, true);
      assert.equal(options.headers.Authorization, "lin_api_secret_key");

      const body = JSON.parse(options.payload);
      assert.equal(body.variables.maxDueDate, "2026-12-18");

      if (!body.variables.after) {
        return {
          status: 200,
          body: {
            data: {
              viewer: {
                assignedIssues: {
                  nodes: [
                    {
                      identifier: "JRV-4",
                      title: "Low due tomorrow",
                      dueDate: "2026-12-16",
                      priorityLabel: "Low",
                      url: "https://linear.app/team/issue/JRV-4",
                      team: { name: "Core", key: "JRV" },
                      state: { name: "Backlog", type: "backlog" },
                    },
                    {
                      identifier: "JRV-2",
                      title: "Urgent due tomorrow",
                      dueDate: "2026-12-16",
                      priorityLabel: "Urgent",
                      url: "https://linear.app/team/issue/JRV-2",
                      team: { name: "Core", key: "JRV" },
                      state: { name: "In Progress", type: "started" },
                    },
                    {
                      identifier: "JRV-5",
                      title: "Completed should be filtered",
                      dueDate: "2026-12-14",
                      priorityLabel: "Urgent",
                      url: "https://linear.app/team/issue/JRV-5",
                      team: { name: "Core", key: "JRV" },
                      state: { name: "Done", type: "completed" },
                    },
                  ],
                  pageInfo: { hasNextPage: true, endCursor: "cursor-2" },
                },
              },
            },
          },
        };
      }

      assert.equal(body.variables.after, "cursor-2");
      return {
        status: 200,
        body: {
          data: {
            viewer: {
              assignedIssues: {
                nodes: [
                  {
                    identifier: "JRV-1",
                    title: "Overdue item",
                    dueDate: "2026-12-13",
                    priorityLabel: "Medium",
                    url: "https://linear.app/team/issue/JRV-1",
                    team: { name: "Platform", key: "PLT" },
                    state: { name: "In Progress", type: "started" },
                  },
                  {
                    identifier: "JRV-3",
                    title: "Due today",
                    dueDate: "2026-12-15",
                    priorityLabel: "High",
                    url: "https://linear.app/team/issue/JRV-3",
                    team: { name: "Platform", key: "PLT" },
                    state: { name: "Todo", type: "unstarted" },
                  },
                ],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          },
        },
      };
    },
  });

  const config = context.loadConfig();
  const issues = Array.from(context.fetchDueLinearIssues(config, "2026-12-15"));

  assert.equal(fetchCalls.length, 2);
  assert.deepEqual(
    issues.map((i) => i.identifier),
    ["JRV-1", "JRV-3", "JRV-2", "JRV-4"]
  );
  assert.equal(issues[0].isOverdue, true);
  assert.equal(issues[1].isOverdue, false);
  assert.equal(issues[0].team, "Platform");
  assert.equal(issues[0].state, "In Progress");
  assert.equal(issues[0].priorityLabel, "Medium");
  assert.equal(issues[0].dueDate, "2026-12-13");
  assert.equal(issues[0].url, "https://linear.app/team/issue/JRV-1");
});

test("fetchDueLinearIssues throws descriptive errors on HTTP failure and GraphQL errors", () => {
  const { context: httpErrCtx } = createGasContext({
    properties: { LINEAR_API_KEY: "lin_api_secret_key" },
    fetchHandler() {
      return {
        status: 401,
        body: { message: "Authentication failed for lin_api_secret_key" },
      };
    },
  });
  assert.throws(
    () =>
      httpErrCtx.fetchDueLinearIssues(httpErrCtx.loadConfig(), "2026-12-15"),
    /HTTP 401/
  );

  const { context: gqlErrCtx } = createGasContext({
    properties: { LINEAR_API_KEY: "lin_api_secret_key" },
    fetchHandler() {
      return {
        status: 200,
        body: { errors: [{ message: "Field 'badField' doesn't exist" }] },
      };
    },
  });
  assert.throws(
    () => gqlErrCtx.fetchDueLinearIssues(gqlErrCtx.loadConfig(), "2026-12-15"),
    /GraphQL query failed/
  );
});

test("sanitizeErrorMessage_ redacts linearApiKey alongside notion and telegram secrets", () => {
  const { context } = createGasContext({
    properties: { LINEAR_API_KEY: "lin_api_super_secret" },
  });
  const config = context.loadConfig();

  const sanitized = context.sanitizeErrorMessage_(
    new Error(
      "Failed with lin_api_super_secret, notion-secret-token, and tg-secret-token"
    ),
    config
  );

  assert.equal(sanitized.includes("lin_api_super_secret"), false);
  assert.equal(sanitized.includes("notion-secret-token"), false);
  assert.equal(sanitized.includes("tg-secret-token"), false);
  assert.equal(
    sanitized,
    "Failed with [REDACTED], [REDACTED], and [REDACTED]"
  );
});

test("formatLinearIssuesSection_ and formatMorningBriefing handle enabled/disabled Linear and escape HTML", () => {
  const { context } = createGasContext();

  const withoutLinear = context.formatMorningBriefing({
    dateLabel: "Salı, 15 Aralık 2026",
    events: [],
    tasksSummary: { priorityTasks: [], weeklyOpen: [] },
    dueNotes: [],
    linearEnabled: false,
    linearIssues: null,
  });
  assert.equal(withoutLinear.includes("Linear Görevleri"), false);

  const withLinear = context.formatMorningBriefing({
    dateLabel: "Salı, 15 Aralık 2026",
    todayIso: "2026-12-15",
    events: [],
    tasksSummary: { priorityTasks: [], weeklyOpen: [] },
    dueNotes: [],
    linearEnabled: true,
    linearIssues: [
      {
        identifier: "JRV-9",
        title: "Fix <script> & parsing",
        team: "Core",
        state: "In Progress",
        priorityLabel: "High",
        dueDate: "2026-12-14",
        isOverdue: true,
        url: "https://linear.app/team/issue/JRV-9",
      },
      {
        identifier: "JRV-10",
        title: "Today backlog task",
        team: "Core",
        state: "Backlog",
        priorityLabel: "Urgent",
        dueDate: "2026-12-15",
        isOverdue: false,
        url: "https://linear.app/team/issue/JRV-10",
      },
      {
        identifier: "JRV-11",
        title: "Tomorrow task",
        team: "Core",
        state: "Todo",
        priorityLabel: "Medium",
        dueDate: "2026-12-16",
        isOverdue: false,
        url: "https://linear.app/team/issue/JRV-11",
      },
    ],
  });
  assert.equal(withLinear.includes("📌 <b>Linear Görevleri</b>"), true);
  assert.equal(withLinear.includes("<b>Gecikenler</b>"), true);
  assert.equal(withLinear.includes("<b>15.12.2026 (Bugün)</b>"), true);
  assert.equal(withLinear.includes("<b>16.12.2026 (Yarın)</b>"), true);
  assert.equal(withLinear.includes("<b>[Gecikmiş]</b>"), true);
  assert.equal(withLinear.includes("JRV-9"), true);
  assert.equal(withLinear.includes("Fix &lt;script&gt; &amp; parsing"), true);
  assert.equal(withLinear.includes("14.12.2026"), true);
});

test("sendMorningBriefing isolates Linear failures and redacts LINEAR_API_KEY in Telegram and logs", () => {
  let sentTelegramText = "";

  const { context, logs } = createGasContext({
    properties: { LINEAR_API_KEY: "lin_api_leak_check_999" },
    fetchHandler(url) {
      if (url === "https://api.linear.app/graphql") {
        return {
          status: 500,
          body: { message: "Internal error for key lin_api_leak_check_999" },
        };
      }
      if (url.startsWith("https://api.notion.com/v1/databases/")) {
        return { status: 200, body: { results: [], has_more: false } };
      }
      if (url.startsWith("https://api.telegram.org/")) {
        return { status: 200, body: { ok: true, result: { message_id: 1 } } };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  // Capture the exact Telegram HTML message sent by sendMorningBriefing.
  const origSendTelegram = context.sendTelegramMessage;
  context.sendTelegramMessage = function (config, htmlText) {
    sentTelegramText = htmlText;
    return origSendTelegram(config, htmlText);
  };

  const result = context.sendMorningBriefing(
    new Date("2026-12-15T08:00:00+03:00")
  );

  assert.equal(result.chunksSent, 1);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /^Linear:/);
  assert.equal(result.errors[0].includes("lin_api_leak_check_999"), false);
  assert.equal(result.errors[0].includes("[REDACTED]"), true);

  assert.equal(sentTelegramText.includes("📅 <b>Bugünün Takvimi</b>"), true);
  assert.equal(
    sentTelegramText.includes(
      "✅ <b>Bugünün Öncelikli Görevleri &amp; Gecikenler</b>"
    ),
    true
  );
  assert.equal(
    sentTelegramText.includes("📝 <b>Kendime Notlar Hatırlatmaları</b>"),
    true
  );
  assert.equal(
    sentTelegramText.includes("Linear verisi alınamadı"),
    true
  );
  assert.equal(sentTelegramText.includes("⚠️ <b>Sistem Notu</b>"), true);
  assert.equal(sentTelegramText.includes("lin_api_leak_check_999"), false);

  for (const line of logs) {
    assert.equal(line.includes("lin_api_leak_check_999"), false);
  }
});

test("sendMorningBriefing skips Linear cleanly when disabled", () => {
  let sentTelegramText = "";
  const seenUrls = [];

  const { context } = createGasContext({
    fetchHandler(url) {
      seenUrls.push(url);
      if (url.startsWith("https://api.notion.com/v1/databases/")) {
        return { status: 200, body: { results: [], has_more: false } };
      }
      if (url.startsWith("https://api.telegram.org/")) {
        return { status: 200, body: { ok: true, result: { message_id: 1 } } };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const origSendTelegram = context.sendTelegramMessage;
  context.sendTelegramMessage = function (config, htmlText) {
    sentTelegramText = htmlText;
    return origSendTelegram(config, htmlText);
  };

  const result = context.sendMorningBriefing(
    new Date("2026-12-15T08:00:00+03:00")
  );

  assert.equal(result.chunksSent, 1);
  assert.equal(result.errors.length, 0);
  assert.equal(
    seenUrls.some((u) => u.includes("linear.app")),
    false
  );
  assert.equal(sentTelegramText.includes("Linear Görevleri"), false);
  assert.equal(sentTelegramText.includes("Sistem Notu"), false);
});
