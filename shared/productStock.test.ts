import { describe, expect, it } from "vitest";
import {
  productStockEntryInputSchema,
  stockAfterDelta,
} from "./productStock";

const validEntry = {
  idempotencyKey: "b9d50a1e-9e11-44cc-88cb-3101deed7b9d",
  productId: 3,
  quantity: 4,
  movementDate: "2026-12-17",
};

describe("product stock ledger rules", () => {
  it("accepts a valid entry and optional nonnegative cost and metadata", () => {
    expect(
      productStockEntryInputSchema.parse({
        ...validEntry,
        unitCostCents: 0,
        supplier: "Fornecedor",
        reference: "NF-102",
        notes: "Reposição",
      })
    ).toMatchObject({ ...validEntry, unitCostCents: 0 });
  });

  it("rejects invalid idempotency keys, quantities, product IDs, dates and costs", () => {
    for (const invalid of [
      { ...validEntry, idempotencyKey: "not-a-uuid" },
      { ...validEntry, quantity: 0 },
      { ...validEntry, quantity: 2_147_483_648 },
      { ...validEntry, productId: -1 },
      { ...validEntry, movementDate: "2026-02-30" },
      { ...validEntry, unitCostCents: -1 },
    ]) {
      expect(productStockEntryInputSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("applies positive and negative movements without allowing negative or overflowing balances", () => {
    expect(stockAfterDelta(10, 3)).toBe(13);
    expect(stockAfterDelta(10, -10)).toBe(0);
    expect(() => stockAfterDelta(9, -10)).toThrow("Estoque insuficiente");
    expect(() => stockAfterDelta(2_147_483_647, 1)).toThrow("excede o limite");
    expect(() => stockAfterDelta(-1, 1)).toThrow(RangeError);
  });
});
