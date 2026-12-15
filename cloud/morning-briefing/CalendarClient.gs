/**
 * Jarvis OS — Primary Google Calendar Client
 *
 * Reads today's events strictly from the user's primary Google Calendar
 * (CalendarApp.getDefaultCalendar()) across 00:00:00–23:59:59 Europe/Istanbul.
 */

/**
 * Computes the start (00:00:00) and end (23:59:59) Date bounds for the given
 * day in Europe/Istanbul (TRT).
 *
 * @param {Date} date Reference date.
 * @return {{startOfDay: Date, endOfDay: Date, todayIso: string}}
 */
function getTrtDayBounds_(date) {
  const todayIso = getTodayIsoTrt(date);
  const tzOffset = getTrtOffsetString_(date);

  return {
    todayIso: todayIso,
    startOfDay: new Date(todayIso + "T00:00:00" + tzOffset),
    endOfDay: new Date(todayIso + "T23:59:59" + tzOffset),
  };
}

/**
 * Fetches today's events from the user's primary Google Calendar.
 * Lists all-day events first, followed by chronologically sorted timed events.
 *
 * @param {Date=} now Optional reference date (defaults to current time).
 * @return {Array<{
 *   isAllDay: boolean,
 *   startTime: string,
 *   endTime: string,
 *   title: string,
 *   location: string
 * }>}
 */
function fetchTodayCalendarEvents(now) {
  const date = resolveDate_(now);
  const calendar = CalendarApp.getDefaultCalendar();
  if (!calendar) {
    throw new Error("Primary Google Calendar is not accessible.");
  }

  const bounds = getTrtDayBounds_(date);
  const rawEvents = calendar.getEvents(bounds.startOfDay, bounds.endOfDay) || [];
  const declinedStatus =
    typeof CalendarApp !== "undefined" && CalendarApp.GuestStatus
      ? CalendarApp.GuestStatus.NO
      : null;

  const entries = [];

  for (let i = 0; i < rawEvents.length; i++) {
    const event = rawEvents[i];

    // Skip invitations the user explicitly declined.
    if (
      declinedStatus !== null &&
      typeof event.getMyStatus === "function" &&
      event.getMyStatus() === declinedStatus
    ) {
      continue;
    }

    const isAllDay = Boolean(event.isAllDayEvent());
    const rawTitle = typeof event.getTitle === "function" ? event.getTitle() : "";
    const rawLocation =
      typeof event.getLocation === "function" ? event.getLocation() : "";
    const title = String(rawTitle || "").trim() || "(Başlıksız Etkinlik)";
    const location = String(rawLocation || "").trim();

    let startTime = "";
    let endTime = "";
    let startMs = 0;
    let endMs = 0;

    if (!isAllDay) {
      const startDate = event.getStartTime();
      const endDate = event.getEndTime();
      // Skip events from the previous day that ended right at 00:00:00 TRT.
      if (endDate && endDate.getTime() <= bounds.startOfDay.getTime()) {
        continue;
      }
      startMs = startDate ? startDate.getTime() : 0;
      endMs = endDate ? endDate.getTime() : 0;
      startTime = startDate
        ? Utilities.formatDate(startDate, TRT_TIMEZONE, "HH:mm")
        : "";
      endTime = endDate
        ? Utilities.formatDate(endDate, TRT_TIMEZONE, "HH:mm")
        : "";
    }

    entries.push({
      sortMeta: { isAllDay: isAllDay, startMs: startMs, endMs: endMs },
      event: {
        isAllDay: isAllDay,
        startTime: startTime,
        endTime: endTime,
        title: title,
        location: location,
      },
    });
  }

  entries.sort(function (a, b) {
    if (a.sortMeta.isAllDay !== b.sortMeta.isAllDay) {
      return a.sortMeta.isAllDay ? -1 : 1;
    }
    if (!a.sortMeta.isAllDay) {
      if (a.sortMeta.startMs !== b.sortMeta.startMs) {
        return a.sortMeta.startMs - b.sortMeta.startMs;
      }
      if (a.sortMeta.endMs !== b.sortMeta.endMs) {
        return a.sortMeta.endMs - b.sortMeta.endMs;
      }
    }
    return a.event.title.localeCompare(b.event.title);
  });

  return entries.map(function (entry) {
    return entry.event;
  });
}
