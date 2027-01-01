import { describe, expect, it } from "vitest";
import { dashboardMonthlyComparisonDates } from "./dashboardMonthlyComparison";

describe("dashboardMonthlyComparisonDates", () => {
  it("compares the current month through today with the full preceding month", () => {
    expect(dashboardMonthlyComparisonDates("month", "2027-01-01")).toEqual({
      selected: {
        from: "2027-01-01",
        to: "2027-01-31",
        asOf: "2027-01-01",
      },
      comparison: {
        from: "2026-12-01",
        to: "2026-12-31",
      },
    });
  });

  it("compares the selected previous month with the month before it", () => {
    expect(
      dashboardMonthlyComparisonDates("previousMonth", "2027-01-01")
    ).toEqual({
      selected: {
        from: "2026-12-01",
        to: "2026-12-31",
        asOf: "2026-12-31",
      },
      comparison: {
        from: "2026-11-01",
        to: "2026-11-30",
      },
    });
  });

  it("uses all leap-year February dates when February is selected", () => {
    expect(
      dashboardMonthlyComparisonDates("previousMonth", "2024-03-20")
    ).toEqual({
      selected: {
        from: "2024-02-01",
        to: "2024-02-29",
        asOf: "2024-02-29",
      },
      comparison: {
        from: "2024-01-01",
        to: "2024-01-31",
      },
    });
  });
});
