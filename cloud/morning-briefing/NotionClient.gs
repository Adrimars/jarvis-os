/**
 * Jarvis OS — Read-Only Notion REST API Client
 *
 * Queries `3. Tasks & Weekly Tracker` and `4. Kendime Notlar` using Notion's
 * REST API (POST /v1/databases/{id}/query). Strictly read-only: never mutates
 * pages or note statuses.
 */

const NOTION_API_BASE_URL_ = "https://api.notion.com/v1";
const NOTION_MAX_QUERY_PAGES_ = 25;
const WEEKLY_GOALS_HORIZON_DAYS_ = 7;

const PRIORITY_RANK_ = {
  Yüksek: 1,
  Orta: 2,
  Düşük: 3,
};

/**
 * Executes a paginated read-only query against a Notion database.
 *
 * @param {Object} config Loaded configuration from loadConfig().
 * @param {string} databaseId Notion database UUID.
 * @param {Object=} filterPayload Optional Notion filter object.
 * @param {Array<Object>=} sortsPayload Optional Notion sorts array.
 * @return {Array<Object>} All matching Notion page objects across pages.
 */
function queryNotionDatabase(config, databaseId, filterPayload, sortsPayload) {
  if (!config || !config.notionToken) {
    throw new Error("Missing Notion token in configuration.");
  }
  if (!databaseId || !String(databaseId).trim()) {
    throw new Error("Missing Notion database ID for query.");
  }

  const cleanDbId = String(databaseId).trim();
  const url =
    NOTION_API_BASE_URL_ +
    "/databases/" +
    encodeURIComponent(cleanDbId) +
    "/query";
  const notionVersion = config.notionApiVersion || NOTION_API_VERSION;

  const allResults = [];
  let startCursor = null;

  for (let pageIndex = 0; pageIndex < NOTION_MAX_QUERY_PAGES_; pageIndex++) {
    const requestBody = { page_size: 100 };
    if (filterPayload) {
      requestBody.filter = filterPayload;
    }
    if (Array.isArray(sortsPayload) && sortsPayload.length > 0) {
      requestBody.sorts = sortsPayload;
    }
    if (startCursor) {
      requestBody.start_cursor = startCursor;
    }

    const response = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      headers: {
        Authorization: "Bearer " + config.notionToken,
        "Notion-Version": notionVersion,
      },
      payload: JSON.stringify(requestBody),
      muteHttpExceptions: true,
    });

    const statusCode = response.getResponseCode();
    const rawBody = response.getContentText() || "";

    if (statusCode !== 200) {
      const errorDetail = extractNotionErrorDetail_(rawBody);
      throw new Error(
        "Notion API query failed (HTTP " +
          statusCode +
          ") for database " +
          cleanDbId +
          ": " +
          errorDetail
      );
    }

    let parsed;
    try {
      parsed = JSON.parse(rawBody);
    } catch (err) {
      throw new Error(
        "Notion API returned invalid JSON for database " + cleanDbId + "."
      );
    }

    if (Array.isArray(parsed.results)) {
      for (let i = 0; i < parsed.results.length; i++) {
        allResults.push(parsed.results[i]);
      }
    }

    if (
      parsed.has_more &&
      parsed.next_cursor &&
      parsed.next_cursor !== startCursor
    ) {
      startCursor = parsed.next_cursor;
    } else {
      break;
    }
  }

  return allResults;
}

/**
 * Extracts a safe, concise error message from a Notion API error response.
 *
 * @param {string} rawBody
 * @return {string}
 */
function extractNotionErrorDetail_(rawBody) {
  try {
    const parsed = JSON.parse(rawBody);
    const parts = [];
    if (parsed && parsed.code) {
      parts.push(String(parsed.code));
    }
    if (parsed && parsed.message) {
      parts.push(String(parsed.message));
    }
    if (parts.length > 0) {
      return parts.join(" — ");
    }
  } catch (e) {
    // Fall through to truncated raw body.
  }
  const snippet = String(rawBody || "Empty response body").trim();
  return snippet.length > 200 ? snippet.slice(0, 200) + "..." : snippet;
}

/**
 * Safely extracts plain text from a Notion title property.
 *
 * @param {Object} page Notion page object.
 * @param {string} propName Property name.
 * @return {string}
 */
function getTitleProp(page, propName) {
  const prop = page && page.properties && page.properties[propName];
  if (!prop || !Array.isArray(prop.title)) {
    return "";
  }
  return prop.title
    .map(function (segment) {
      return segment && segment.plain_text ? String(segment.plain_text) : "";
    })
    .join("")
    .trim();
}

/**
 * Safely extracts the selected option name from a Notion select property.
 *
 * @param {Object} page Notion page object.
 * @param {string} propName Property name.
 * @return {string}
 */
function getSelectProp(page, propName) {
  const prop = page && page.properties && page.properties[propName];
  if (!prop || !prop.select || !prop.select.name) {
    return "";
  }
  return String(prop.select.name).trim();
}

/**
 * Safely extracts the start date string from a Notion date property.
 *
 * @param {Object} page Notion page object.
 * @param {string} propName Property name.
 * @return {string}
 */
function getDateProp(page, propName) {
  const prop = page && page.properties && page.properties[propName];
  if (!prop || !prop.date || !prop.date.start) {
    return "";
  }
  return String(prop.date.start).trim();
}

/**
 * Safely extracts plain text from a Notion rich_text property.
 *
 * @param {Object} page Notion page object.
 * @param {string} propName Property name.
 * @return {string}
 */
function getRichTextProp(page, propName) {
  const prop = page && page.properties && page.properties[propName];
  if (!prop || !Array.isArray(prop.rich_text)) {
    return "";
  }
  return prop.rich_text
    .map(function (segment) {
      return segment && segment.plain_text ? String(segment.plain_text) : "";
    })
    .join("")
    .trim();
}

/**
 * Normalizes a Notion date/datetime string to a YYYY-MM-DD calendar date in TRT.
 *
 * @param {string} rawDate
 * @return {string}
 */
function normalizeNotionDateToIsoTrt_(rawDate) {
  if (!rawDate) {
    return "";
  }
  const trimmed = String(rawDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    return getTodayIsoTrt(parsed);
  }
  return trimmed.slice(0, 10);
}

/**
 * Returns a numeric sort key for Priority (Yüksek -> Orta -> Düşük -> other).
 *
 * @param {string} priority
 * @return {number}
 */
function getPriorityRank_(priority) {
  return PRIORITY_RANK_[priority] || 4;
}

/**
 * Comparator sorting tasks overdue-first, then Priority, then Due Date, then Title.
 *
 * @param {Object} a
 * @param {Object} b
 * @return {number}
 */
function compareTasks_(a, b) {
  if (a.isOverdue !== b.isOverdue) {
    return a.isOverdue ? -1 : 1;
  }
  const rankDiff = getPriorityRank_(a.priority) - getPriorityRank_(b.priority);
  if (rankDiff !== 0) {
    return rankDiff;
  }
  const dateA = a.dueDate || "9999-12-31";
  const dateB = b.dueDate || "9999-12-31";
  if (dateA !== dateB) {
    return dateA < dateB ? -1 : 1;
  }
  return a.title.localeCompare(b.title);
}

/**
 * Queries `3. Tasks & Weekly Tracker` for open (Status != Tamamlandı) overdue,
 * due-today, and weekly-scope tasks.
 *
 * @param {Object} config Loaded configuration from loadConfig().
 * @param {string} todayIso Today's TRT ISO date ("YYYY-MM-DD").
 * @return {{
 *   overdue: Array<Object>,
 *   dueToday: Array<Object>,
 *   priorityTasks: Array<Object>,
 *   weeklyOpen: Array<Object>
 * }}
 */
function fetchTasksSummary(config, todayIso) {
  const trtOffset =
    typeof getTrtOffsetString_ === "function"
      ? getTrtOffsetString_()
      : "+03:00";
  const endOfTodayTrt = todayIso + "T23:59:59" + trtOffset;
  const weeklyHorizonIso =
    typeof addDaysToIsoDate === "function"
      ? addDaysToIsoDate(todayIso, WEEKLY_GOALS_HORIZON_DAYS_)
      : "";
  const filterPayload = {
    and: [
      { property: "Status", select: { does_not_equal: "Tamamlandı" } },
      {
        or: [
          { property: "Due Date", date: { on_or_before: endOfTodayTrt } },
          { property: "Scope", select: { equals: "Haftalık" } },
        ],
      },
    ],
  };

  const pages = queryNotionDatabase(
    config,
    config.notionTasksDbId,
    filterPayload
  );

  const overdue = [];
  const dueToday = [];
  const weeklyOpen = [];

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const title = getTitleProp(page, "Task") || "(İsimsiz Görev)";
    const status = getSelectProp(page, "Status");
    const scope = getSelectProp(page, "Scope");
    const priority = getSelectProp(page, "Priority");
    const area = getSelectProp(page, "Area");
    const dueDateRaw = getDateProp(page, "Due Date");
    const dueDate = normalizeNotionDateToIsoTrt_(dueDateRaw);
    const notes = getRichTextProp(page, "Notes");

    if (status === "Tamamlandı") {
      continue;
    }

    const isOverdue = Boolean(dueDate && dueDate < todayIso);
    const isDueToday = Boolean(dueDate && dueDate === todayIso);

    const task = {
      id: page.id || "",
      title: title,
      status: status,
      scope: scope,
      priority: priority,
      area: area,
      dueDate: dueDate,
      dueDateRaw: dueDateRaw,
      notes: notes,
      isOverdue: isOverdue,
    };

    if (isOverdue) {
      overdue.push(task);
    } else if (isDueToday) {
      dueToday.push(task);
    }

    if (scope === "Haftalık" && (!dueDate || !weeklyHorizonIso || dueDate <= weeklyHorizonIso)) {
      weeklyOpen.push(task);
    }
  }

  overdue.sort(compareTasks_);
  dueToday.sort(compareTasks_);
  weeklyOpen.sort(compareTasks_);

  return {
    overdue: overdue,
    dueToday: dueToday,
    priorityTasks: overdue.concat(dueToday),
    weeklyOpen: weeklyOpen,
  };
}

/**
 * Queries `4. Kendime Notlar` strictly read-only for active due reminders
 * (Status == "Aktif" AND Remind Date <= todayIso). Never mutates note status.
 *
 * @param {Object} config Loaded configuration from loadConfig().
 * @param {string} todayIso Today's TRT ISO date ("YYYY-MM-DD").
 * @return {Array<Object>} Due notes sorted by Remind Date ascending.
 */
function fetchDueNotes(config, todayIso) {
  const trtOffset =
    typeof getTrtOffsetString_ === "function"
      ? getTrtOffsetString_()
      : "+03:00";
  const endOfTodayTrt = todayIso + "T23:59:59" + trtOffset;
  const filterPayload = {
    and: [
      { property: "Status", select: { equals: "Aktif" } },
      { property: "Remind Date", date: { on_or_before: endOfTodayTrt } },
    ],
  };
  const sortsPayload = [{ property: "Remind Date", direction: "ascending" }];

  const pages = queryNotionDatabase(
    config,
    config.notionNotesDbId,
    filterPayload,
    sortsPayload
  );

  const dueNotes = [];

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const status = getSelectProp(page, "Status");
    const remindDateRaw = getDateProp(page, "Remind Date");
    const remindDate = normalizeNotionDateToIsoTrt_(remindDateRaw);

    if (status !== "Aktif" || !remindDate || remindDate > todayIso) {
      continue;
    }

    dueNotes.push({
      id: page.id || "",
      title: getTitleProp(page, "Note") || "(İsimsiz Not)",
      type: getSelectProp(page, "Type"),
      status: status,
      remindDate: remindDate,
      remindDateRaw: remindDateRaw,
      isOverdue: remindDate < todayIso,
    });
  }

  dueNotes.sort(function (a, b) {
    if (a.remindDate !== b.remindDate) {
      return a.remindDate < b.remindDate ? -1 : 1;
    }
    return a.title.localeCompare(b.title);
  });

  return dueNotes;
}
