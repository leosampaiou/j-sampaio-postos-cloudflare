import { lastDayOfMonth, shiftCalendarDate } from "./businessDate";

export type DashboardRange =
  | "today"
  | "yesterday"
  | "7"
  | "30"
  | "month"
  | "previousMonth"
  | "custom";

export function dashboardRangeDates(
  range: DashboardRange,
  today: string,
  customFrom: string,
  customTo: string
) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const yesterday = shiftCalendarDate(today, -1);
  const previousMonthEnd = shiftCalendarDate(monthStart, -1);
  const previousMonthStart = `${previousMonthEnd.slice(0, 7)}-01`;

  const from =
    range === "custom"
      ? customFrom
      : range === "today"
        ? today
        : range === "yesterday"
          ? yesterday
          : range === "previousMonth"
            ? previousMonthStart
            : range === "month"
              ? monthStart
              : range === "30"
                ? shiftCalendarDate(today, -29)
                : shiftCalendarDate(today, -6);
  const to =
    range === "custom"
      ? customTo
      : range === "yesterday"
        ? yesterday
        : range === "previousMonth"
          ? previousMonthEnd
          : range === "month"
            ? lastDayOfMonth(today)
            : today;

  return {
    from,
    to,
    validCustomRange:
      range !== "custom" ||
      (Boolean(customFrom && customTo) && customFrom <= customTo),
  };
}
