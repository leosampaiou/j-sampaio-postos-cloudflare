import { z } from "zod";
import { isValidCalendarDate } from "./businessDate";

export const MAX_STOCK_INTEGER = 2_147_483_647;

export const productStockEntryInputSchema = z.object({
  idempotencyKey: z.string().uuid(),
  productId: z.number().int().positive().max(MAX_STOCK_INTEGER),
  quantity: z.number().int().positive().max(MAX_STOCK_INTEGER),
  movementDate: z.string().refine(isValidCalendarDate, "Data inválida."),
  unitCostCents: z.number().int().min(0).max(MAX_STOCK_INTEGER).optional(),
  supplier: z.string().trim().max(200).optional(),
  reference: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(1_000).optional(),
});

export type ProductStockEntryInput = z.infer<
  typeof productStockEntryInputSchema
>;

/** Applies an inventory delta while preserving PostgreSQL's signed integer bounds. */
export function stockAfterDelta(stockBefore: number, quantityDelta: number) {
  if (
    !Number.isSafeInteger(stockBefore) ||
    stockBefore < 0 ||
    stockBefore > MAX_STOCK_INTEGER ||
    !Number.isSafeInteger(quantityDelta) ||
    Math.abs(quantityDelta) > MAX_STOCK_INTEGER
  ) {
    throw new RangeError("Movimento de estoque fora do limite permitido.");
  }

  const stockAfter = stockBefore + quantityDelta;
  if (
    !Number.isSafeInteger(stockAfter) ||
    stockAfter < 0 ||
    stockAfter > MAX_STOCK_INTEGER
  ) {
    throw new RangeError(
      stockAfter < 0
        ? "Estoque insuficiente para este movimento."
        : "O saldo de estoque excede o limite permitido."
    );
  }
  return stockAfter;
}
