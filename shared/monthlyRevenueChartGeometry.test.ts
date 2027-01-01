import { describe, expect, it } from "vitest";
import { buildMonthlyRevenueComparison } from "./monthlyRevenueComparison";
import { buildMonthlyRevenueChartGeometry } from "./monthlyRevenueChartGeometry";

describe("buildMonthlyRevenueChartGeometry", () => {
  it("creates visible area and line paths for both month series", () => {
    const points = buildMonthlyRevenueComparison(
      "2027-01-01",
      "2026-12-01",
      "2027-01-03",
      [
        { date: "2027-01-01", salesCents: 25_000 },
        { date: "2027-01-03", salesCents: 42_500 },
      ],
      [
        { date: "2026-12-01", salesCents: 18_000 },
        { date: "2026-12-03", salesCents: 31_000 },
      ]
    );

    const geometry = buildMonthlyRevenueChartGeometry(points);

    expect(geometry.currentAreaPath).toMatch(/^M .* Z$/);
    expect(geometry.previousAreaPath).toMatch(/^M .* Z$/);
    expect(geometry.currentLinePath).toContain("L");
    expect(geometry.previousLinePath).toContain("L");
    expect(geometry.currentPoints).toHaveLength(3);
    expect(geometry.previousPoints).toHaveLength(31);
    expect(geometry.currentTotal).toBe(67_500);
    expect(geometry.previousTotal).toBe(49_000);
    expect(geometry.currentPoints[0].y).toBeLessThan(geometry.plotBottom);
  });

  it("places a single current-month sale visibly and leaves future dates out", () => {
    const points = buildMonthlyRevenueComparison(
      "2027-01-01",
      "2026-12-01",
      "2027-01-01",
      [{ date: "2027-01-01", salesCents: 42_500 }],
      []
    );

    const geometry = buildMonthlyRevenueChartGeometry(points);

    expect(geometry.currentPoints).toHaveLength(1);
    expect(geometry.currentLinePath).toMatch(/^M /);
    expect(geometry.currentAreaPath).toMatch(/^M .* Z$/);
    expect(geometry.previousAreaPath).toBe("");
    expect(geometry.currentPoints[0].value).toBe(42_500);
    expect(geometry.currentPoints[0].y).toBeLessThan(geometry.plotBottom);
  });

  it("normalizes numeric string values instead of silently dropping them", () => {
    const geometry = buildMonthlyRevenueChartGeometry([
      {
        day: 1,
        label: "01",
        currentMonthSalesCents: "50000" as unknown as number,
        previousMonthSalesCents: null,
      },
    ]);

    expect(geometry.currentTotal).toBe(50_000);
    expect(geometry.currentPoints[0].value).toBe(50_000);
    expect(geometry.currentLinePath).not.toBe("");
  });
});
