import { describe, expect, it } from "vitest";
import { dashboardRangeDates } from "./dashboardPeriod";

describe("dashboard date ranges", () => {
  it("covers the complete previous month across a year boundary", () => {
    expect(dashboardRangeDates("previousMonth", "2027-01-01", "", "")).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
      validCustomRange: true,
    });
  });

  it("includes February 29 when the previous month is a leap-year February", () => {
    expect(dashboardRangeDates("previousMonth", "2024-03-20", "", "")).toEqual({
      from: "2024-02-01",
      to: "2024-02-29",
      validCustomRange: true,
    });
  });

  it("marks a reversed custom period invalid", () => {
    expect(
      dashboardRangeDates("custom", "2027-01-01", "2026-12-31", "2026-12-01")
    ).toMatchObject({
      from: "2026-12-31",
      to: "2026-12-01",
      validCustomRange: false,
    });
  });
});
