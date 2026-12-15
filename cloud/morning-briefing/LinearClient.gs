/**
 * Jarvis OS — Read-Only Linear GraphQL API Client
 *
 * Queries `viewer.assignedIssues` via POST https://api.linear.app/graphql
 * for open issues (state.type in ["backlog", "unstarted", "started"]) due on
 * or before today + lookaheadDays. Strictly read-only: never mutates issues.
 */

const LINEAR_API_URL_ = "https://api.linear.app/graphql";
const LINEAR_MAX_QUERY_PAGES_ = 10;
const LINEAR_DEFAULT_LOOKAHEAD_DAYS_ = 3;

const LINEAR_PRIORITY_RANK_ = {
  Urgent: 1,
  High: 2,
  Medium: 3,
  Low: 4,
};

const LINEAR_DUE_ISSUES_QUERY_ = [
  "query DueAssignedIssues($maxDueDate: TimelessDateOrDuration!, $after: String) {",
  "  viewer {",
  "    assignedIssues(",
  '      filter: { state: { type: { in: ["backlog", "unstarted", "started"] } }, dueDate: { lte: $maxDueDate } }',
  "      first: 100",
  "      after: $after",
  "    ) {",
  "      nodes {",
  "        identifier",
  "        title",
  "        dueDate",
  "        priorityLabel",
  "        url",
  "        team {",
  "          name",
  "          key",
  "        }",
  "        state {",
  "          name",
  "          type",
  "        }",
  "      }",
  "      pageInfo {",
  "        hasNextPage",
  "        endCursor",
  "      }",
  "    }",
  "  }",
  "}",
].join("\n");

const LINEAR_ACTIVE_STATE_TYPES_ = {
  backlog: true,
  unstarted: true,
  started: true,
};

/**
 * Extracts a concise error detail string from a Linear HTTP or JSON payload.
 *
 * @param {string} rawBody
 * @return {string}
 */
function extractLinearErrorDetail_(rawBody) {
  try {
    const parsed = JSON.parse(rawBody);
    if (parsed && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
      const messages = parsed.errors
        .map(function (entry) {
          return entry && entry.message ? String(entry.message) : "";
        })
        .filter(Boolean);
      if (messages.length > 0) {
        return messages.join("; ");
      }
    }
    if (parsed && parsed.message) {
      return String(parsed.message);
    }
  } catch (e) {
    // Fall through to truncated raw body.
  }
  const snippet = String(rawBody || "Empty response body").trim();
  return snippet.length > 200 ? snippet.slice(0, 200) + "..." : snippet;
}

/**
 * Executes a single read-only GraphQL request against Linear's API.
 *
 * @param {string} apiKey Linear Personal API Key.
 * @param {string} query GraphQL query document.
 * @param {Object=} variables GraphQL variables.
 * @return {Object} Parsed `data` object from the GraphQL response.
 */
function executeLinearGraphql_(apiKey, query, variables) {
  const response = UrlFetchApp.fetch(LINEAR_API_URL_, {
    method: "post",
    contentType: "application/json",
    headers: {
      // Linear Personal API keys must be passed raw without a "Bearer " prefix.
      Authorization: apiKey,
    },
    payload: JSON.stringify({
      query: query,
      variables: variables || {},
    }),
    muteHttpExceptions: true,
  });

  const statusCode = response.getResponseCode();
  const rawBody = response.getContentText() || "";

  if (statusCode !== 200) {
    throw new Error(
      "Linear API query failed (HTTP " +
        statusCode +
        "): " +
        extractLinearErrorDetail_(rawBody)
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(rawBody);
  } catch (err) {
    throw new Error("Linear API returned invalid JSON.");
  }

  if (parsed && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
    throw new Error(
      "Linear GraphQL query failed: " + extractLinearErrorDetail_(rawBody)
    );
  }

  return (parsed && parsed.data) || {};
}

/**
 * Returns a numeric sort key for Linear priorityLabel
 * (Urgent -> High -> Medium -> Low -> No priority/other).
 *
 * @param {string} priorityLabel
 * @return {number}
 */
function getLinearPriorityRank_(priorityLabel) {
  return LINEAR_PRIORITY_RANK_[priorityLabel] || 5;
}

/**
 * Comparator sorting Linear issues overdue-first, then due date ascending,
 * then priority, then identifier/title.
 *
 * @param {Object} a
 * @param {Object} b
 * @return {number}
 */
function compareLinearIssues_(a, b) {
  if (a.isOverdue !== b.isOverdue) {
    return a.isOverdue ? -1 : 1;
  }
  const dateA = a.dueDate || "9999-12-31";
  const dateB = b.dueDate || "9999-12-31";
  if (dateA !== dateB) {
    return dateA < dateB ? -1 : 1;
  }
  const rankDiff =
    getLinearPriorityRank_(a.priorityLabel) -
    getLinearPriorityRank_(b.priorityLabel);
  if (rankDiff !== 0) {
    return rankDiff;
  }
  const idA = a.identifier || a.title || "";
  const idB = b.identifier || b.title || "";
  return idA.localeCompare(idB);
}

/**
 * Queries Linear for open assigned issues due on or before today + lookaheadDays.
 * Returns [] immediately when Linear is disabled in config.
 *
 * @param {Object} config Loaded configuration from loadConfig().
 * @param {string} todayIso Today's TRT ISO date ("YYYY-MM-DD").
 * @return {Array<{
 *   identifier: string,
 *   title: string,
 *   team: string,
 *   state: string,
 *   priorityLabel: string,
 *   dueDate: string,
 *   isOverdue: boolean,
 *   url: string
 * }>}
 */
function fetchDueLinearIssues(config, todayIso) {
  if (!config || !config.linearEnabled || !config.linearApiKey) {
    return [];
  }

  const lookaheadDays =
    typeof config.linearLookaheadDays === "number" &&
    isFinite(config.linearLookaheadDays) &&
    config.linearLookaheadDays >= 0
      ? Math.floor(config.linearLookaheadDays)
      : LINEAR_DEFAULT_LOOKAHEAD_DAYS_;

  const maxDueDate = addDaysToIsoDate(todayIso, lookaheadDays);
  const allNodes = [];
  let afterCursor = null;

  for (let pageIndex = 0; pageIndex < LINEAR_MAX_QUERY_PAGES_; pageIndex++) {
    const data = executeLinearGraphql_(
      config.linearApiKey,
      LINEAR_DUE_ISSUES_QUERY_,
      {
        maxDueDate: maxDueDate,
        after: afterCursor,
      }
    );

    const connection =
      data && data.viewer && data.viewer.assignedIssues
        ? data.viewer.assignedIssues
        : null;

    if (!connection) {
      throw new Error("Linear GraphQL response missing viewer.assignedIssues.");
    }

    if (Array.isArray(connection.nodes)) {
      for (let i = 0; i < connection.nodes.length; i++) {
        allNodes.push(connection.nodes[i]);
      }
    }

    const pageInfo = connection.pageInfo || {};
    if (
      pageInfo.hasNextPage &&
      pageInfo.endCursor &&
      pageInfo.endCursor !== afterCursor
    ) {
      afterCursor = pageInfo.endCursor;
    } else {
      break;
    }
  }

  const normalized = [];

  for (let i = 0; i < allNodes.length; i++) {
    const node = allNodes[i] || {};
    const stateType =
      node.state && node.state.type ? String(node.state.type).trim() : "";
    const dueDateRaw = node.dueDate ? String(node.dueDate).trim() : "";
    const dueDate = dueDateRaw ? dueDateRaw.slice(0, 10) : "";

    if (
      (stateType && !LINEAR_ACTIVE_STATE_TYPES_[stateType]) ||
      !dueDate ||
      dueDate > maxDueDate
    ) {
      continue;
    }

    const teamName =
      node.team && node.team.name
        ? String(node.team.name).trim()
        : node.team && node.team.key
        ? String(node.team.key).trim()
        : "";

    normalized.push({
      identifier: node.identifier ? String(node.identifier).trim() : "",
      title: node.title ? String(node.title).trim() : "(İsimsiz Görev)",
      team: teamName,
      state: node.state && node.state.name ? String(node.state.name).trim() : "",
      priorityLabel: node.priorityLabel
        ? String(node.priorityLabel).trim()
        : "",
      dueDate: dueDate,
      isOverdue: dueDate < todayIso,
      url: node.url ? String(node.url).trim() : "",
    });
  }

  normalized.sort(compareLinearIssues_);
  return normalized;
}
