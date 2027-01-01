export type DailyRevenue = {
  date: string;
  salesCents: number;
};

export type MonthlyRevenueComparisonPoint = {
  day: number;
  label: string;
  currentMonthSalesCents: number | null;
  previousMonthSalesCents: number | null;
};

function daysInMonth(monthStart: string) {
  const [year, month] = monthStart.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function totalsByDay(rows: readonly DailyRevenue[], month: string) {
  const totals = new Map<number, number>();
  for (const row of rows) {
    if (row.date.slice(0, 7) !== month) continue;
    const day = Number(row.date.slice(8, 10));
    totals.set(day, (totals.get(day) ?? 0) + row.salesCents);
  }
  return totals;
}

export function buildMonthlyRevenueComparison(
  currentMonthStart: string,
  previousMonthStart: string,
  asOfDate: string,
  currentMonthRows: readonly DailyRevenue[],
  previousMonthRows: readonly DailyRevenue[],
  currentDaySalesCents?: number
): MonthlyRevenueComparisonPoint[] {
  const currentMonth = currentMonthStart.slice(0, 7);
  const previousMonth = previousMonthStart.slice(0, 7);
  const currentMonthDays = daysInMonth(currentMonthStart);
  const previousMonthDays = daysInMonth(previousMonthStart);
  const currentThroughDay = Math.min(
    Number(asOfDate.slice(8, 10)),
    currentMonthDays
  );
  const lastDay = Math.max(currentThroughDay, previousMonthDays);
  const currentByDay = totalsByDay(currentMonthRows, currentMonth);
  const previousByDay = totalsByDay(previousMonthRows, previousMonth);
  if (
    currentDaySalesCents !== undefined &&
    Number.isFinite(currentDaySalesCents) &&
    currentDaySalesCents >= 0
  ) {
    currentByDay.set(currentThroughDay, currentDaySalesCents);
  }

  return Array.from({ length: lastDay }, (_, index) => {
    const day = index + 1;
    return {
      day,
      label: String(day).padStart(2, "0"),
      currentMonthSalesCents:
        day <= currentThroughDay ? (currentByDay.get(day) ?? 0) : null,
      previousMonthSalesCents:
        day <= previousMonthDays ? (previousByDay.get(day) ?? 0) : null,
    };
  });
}
