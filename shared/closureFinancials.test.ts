import { describe, expect, it } from "vitest";
import { calculateClosureDifferenceCents } from "./closureFinancials";

describe("calculateClosureDifferenceCents", () => {
  it("excludes previously issued notes from the sales difference", () => {
    expect(
      calculateClosureDifferenceCents({
        receivedCents: 150_000,
        notesReceiptsCents: 30_000,
        salesCents: 120_000,
      })
    ).toBe(0);
  });

  it("keeps the old behavior when notes received are omitted", () => {
    expect(
      calculateClosureDifferenceCents({
        receivedCents: 120_500,
        salesCents: 120_000,
      })
    ).toBe(500);
  });

  it("includes product sales when comparing current-turn sales", () => {
    expect(
      calculateClosureDifferenceCents({
        receivedCents: 160_000,
        notesReceiptsCents: 30_000,
        salesCents: 120_000,
        productSalesCents: 10_000,
      })
    ).toBe(0);
  });
});
