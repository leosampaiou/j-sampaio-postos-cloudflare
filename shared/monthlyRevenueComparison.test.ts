import { describe, expect, it } from "vitest";
import { buildMonthlyRevenueComparison } from "./monthlyRevenueComparison";

describe("buildMonthlyRevenueComparison", () => {
  it("aligns the current month through today against all days of the previous month", () => {
    const result = buildMonthlyRevenueComparison(
      "2027-01-01",
      "2026-12-01",
      "2027-01-15",
      [
        { date: "2027-01-01", salesCents: 10_000 },
        { date: "2027-01-03", salesCents: 5_000 },
      ],
      [
        { date: "2026-12-01", salesCents: 8_000 },
        { date: "2026-12-31", salesCents: 12_000 },
      ]
    );

    expect(result).toHaveLength(31);
    expect(result[0]).toEqual({
      day: 1,
      label: "01",
      currentMonthSalesCents: 10_000,
      previousMonthSalesCents: 8_000,
    });
    expect(result[1].currentMonthSalesCents).toBe(0);
    expect(result[2].currentMonthSalesCents).toBe(5_000);
    expect(result[14].currentMonthSalesCents).toBe(0);
    expect(result[15].currentMonthSalesCents).toBeNull();
    expect(result[30]).toEqual({
      day: 31,
      label: "31",
      currentMonthSalesCents: null,
      previousMonthSalesCents: 12_000,
    });
  });

  it("retains the current-month value when the month has only one elapsed day", () => {
    const result = buildMonthlyRevenueComparison(
      "2027-01-01",
      "2026-12-01",
      "2027-01-01",
      [{ date: "2027-01-01", salesCents: 42_500 }],
      [{ date: "2026-12-01", salesCents: 18_000 }]
    );

    expect(result[0].currentMonthSalesCents).toBe(42_500);
    expect(result[1].currentMonthSalesCents).toBeNull();
  });

  it("uses today's dashboard total when the daily series omits or undercounts today", () => {
    const result = buildMonthlyRevenueComparison(
      "2027-01-01",
      "2026-12-01",
      "2027-01-01",
      [],
      [{ date: "2026-12-01", salesCents: 18_000 }],
      42_500
    );

    expect(result[0].currentMonthSalesCents).toBe(42_500);
  });

  it("keeps the available month visible while the comparison query has no rows", () => {
    const currentOnly = buildMonthlyRevenueComparison(
      "2027-01-01",
      "2026-12-01",
      "2027-01-03",
      [{ date: "2027-01-03", salesCents: 27_500 }],
      []
    );
    const previousOnly = buildMonthlyRevenueComparison(
      "2027-01-01",
      "2026-12-01",
      "2027-01-03",
      [],
      [{ date: "2026-12-03", salesCents: 19_000 }]
    );

    expect(currentOnly[2].currentMonthSalesCents).toBe(27_500);
    expect(previousOnly[2].previousMonthSalesCents).toBe(19_000);
  });

  it("handles February in a leap year and leaves nonexistent dates blank", () => {
    const result = buildMonthlyRevenueComparison(
      "2024-03-01",
      "2024-02-01",
      "2024-03-31",
      [],
      []
    );

    expect(result).toHaveLength(31);
    expect(result[28].previousMonthSalesCents).toBe(0);
    expect(result[29].previousMonthSalesCents).toBeNull();
    expect(result[30]).toEqual({
      day: 31,
      label: "31",
      currentMonthSalesCents: 0,
      previousMonthSalesCents: null,
    });
  });
});
