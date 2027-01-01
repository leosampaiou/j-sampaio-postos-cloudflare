import { lastDayOfMonth, shiftCalendarDate } from "./businessDate";

export type MonthlyDashboardRange = "month" | "previousMonth";

export function dashboardMonthlyComparisonDates(
  range: MonthlyDashboardRange,
  today: string
) {
  const currentMonthStart = `${today.slice(0, 7)}-01`;
  const previousMonthEnd = shiftCalendarDate(currentMonthStart, -1);
  const previousMonthStart = `${previousMonthEnd.slice(0, 7)}-01`;
  const selectedStart =
    range === "month" ? currentMonthStart : previousMonthStart;
  const selectedEnd =
    range === "month" ? lastDayOfMonth(today) : previousMonthEnd;
  const comparisonEnd = shiftCalendarDate(selectedStart, -1);
  const comparisonStart = `${comparisonEnd.slice(0, 7)}-01`;

  return {
    selected: {
      from: selectedStart,
      to: selectedEnd,
      asOf: range === "month" ? today : selectedEnd,
    },
    comparison: {
      from: comparisonStart,
      to: comparisonEnd,
    },
  };
}
