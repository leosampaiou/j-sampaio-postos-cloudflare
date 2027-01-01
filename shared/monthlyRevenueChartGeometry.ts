import type { MonthlyRevenueComparisonPoint } from "./monthlyRevenueComparison";

export const MONTHLY_REVENUE_CHART = {
  width: 1000,
  height: 320,
  left: 82,
  right: 18,
  top: 18,
  bottom: 38,
} as const;

export type MonthlyRevenueChartGeometry = {
  maxValue: number;
  plotBottom: number;
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  previousAreaPath: string;
  previousLinePath: string;
  currentAreaPath: string;
  currentLinePath: string;
  previousTotal: number;
  currentTotal: number;
  grid: Array<{ value: number; y: number }>;
  xTicks: Array<{ day: number; x: number }>;
  previousPoints: Array<{ day: number; x: number; y: number; value: number }>;
  currentPoints: Array<{ day: number; x: number; y: number; value: number }>;
};

type SeriesKey = "currentMonthSalesCents" | "previousMonthSalesCents";

export function buildMonthlyRevenueChartGeometry(
  points: readonly MonthlyRevenueComparisonPoint[]
): MonthlyRevenueChartGeometry {
  const { width, height, left, right, top, bottom } = MONTHLY_REVENUE_CHART;
  const plotLeft = left;
  const plotRight = width - right;
  const plotTop = top;
  const plotBottom = height - bottom;
  const plotWidth = plotRight - plotLeft;
  const plotHeight = plotBottom - plotTop;
  const validValues = points.flatMap(point =>
    [point.currentMonthSalesCents, point.previousMonthSalesCents].flatMap(
      value =>
        value !== null && Number.isFinite(Number(value))
          ? [Math.max(0, Number(value))]
          : []
    )
  );
  const maxValue = Math.max(1, ...validValues);
  const domainMax = maxValue * 1.12;
  const xForIndex = (index: number) =>
    points.length <= 1
      ? plotLeft + plotWidth / 2
      : plotLeft + (index / (points.length - 1)) * plotWidth;
  const yForValue = (value: number) =>
    plotTop + (1 - Math.max(0, value) / domainMax) * plotHeight;
  const seriesPoints = (key: SeriesKey) =>
    points.flatMap((point, index) => {
      const rawValue = point[key];
      if (rawValue === null || !Number.isFinite(Number(rawValue))) return [];
      const value = Math.max(0, Number(rawValue));
      return [
        { day: point.day, x: xForIndex(index), y: yForValue(value), value },
      ];
    });
  const visibleSeriesPoints = (key: SeriesKey) => {
    const series = seriesPoints(key);
    return series.some(point => point.value > 0) ? series : [];
  };
  const makeLinePath = (series: ReturnType<typeof seriesPoints>) =>
    series
      .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
      .join(" ");
  const makeAreaPath = (series: ReturnType<typeof seriesPoints>) => {
    if (series.length === 0) return "";
    const first = series[0];
    const last = series[series.length - 1];
    return [
      `M ${first.x} ${plotBottom}`,
      ...series.map(point => `L ${point.x} ${point.y}`),
      `L ${last.x} ${plotBottom} Z`,
    ].join(" ");
  };
  const previousPoints = visibleSeriesPoints("previousMonthSalesCents");
  const currentPoints = visibleSeriesPoints("currentMonthSalesCents");
  const xStep = Math.max(1, Math.round(points.length / 15));

  return {
    maxValue,
    plotBottom,
    plotLeft,
    plotRight,
    plotTop,
    previousAreaPath: makeAreaPath(previousPoints),
    previousLinePath: makeLinePath(previousPoints),
    currentAreaPath: makeAreaPath(currentPoints),
    currentLinePath: makeLinePath(currentPoints),
    previousTotal: previousPoints.reduce((sum, point) => sum + point.value, 0),
    currentTotal: currentPoints.reduce((sum, point) => sum + point.value, 0),
    grid: Array.from({ length: 5 }, (_, index) => {
      const value = (domainMax * (4 - index)) / 4;
      return { value, y: yForValue(value) };
    }),
    xTicks: points.flatMap((point, index) =>
      index % xStep === 0 || index === points.length - 1
        ? [{ day: point.day, x: xForIndex(index) }]
        : []
    ),
    previousPoints,
    currentPoints,
  };
}
