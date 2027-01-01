import { describe, expect, it } from "vitest";
import { aggregateDashboardRevenue } from "./dashboardRevenue";

describe("dashboard revenue aggregation", () => {
  it("includes product sales before closure finalization and avoids double counting", () => {
    const result = aggregateDashboardRevenue(
      [
        {
          id: 10,
          closureDate: "2026-12-01",
          salesCents: 10_000,
          productSalesCents: 3_000,
        },
      ],
      [
        {
          closureId: 10,
          closureDate: "2026-12-01",
          totalCents: 3_000,
        },
        {
          closureId: null,
          closureDate: "2026-12-02",
          totalCents: 1_200,
        },
      ]
    );

    expect(result).toEqual({
      salesCents: 14_200,
      productSalesCents: 4_200,
      byDay: [
        { date: "2026-12-01", salesCents: 13_000 },
        { date: "2026-12-02", salesCents: 1_200 },
      ],
    });
  });

  it("preserves product totals from legacy closures with no sale detail rows", () => {
    expect(
      aggregateDashboardRevenue(
        [
          {
            id: 11,
            closureDate: "2026-11-30",
            salesCents: 5_000,
            productSalesCents: 750,
          },
        ],
        []
      )
    ).toEqual({
      salesCents: 5_750,
      productSalesCents: 750,
      byDay: [{ date: "2026-11-30", salesCents: 5_750 }],
    });
  });
});
