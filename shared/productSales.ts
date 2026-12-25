export type CommissionMode = "none" | "percent" | "fixed";

export type ProductPricing = {
  priceCents: number;
  commissionMode: CommissionMode;
  commissionValue: number;
};

export type CalculatedSaleLine = {
  totalCents: number;
  commissionMode: CommissionMode;
  commissionValue: number;
  commissionCents: number;
};

const MAX_INTEGER = 2_147_483_647;

/** Applies a signed stock change; null means stock tracking is not enabled. */
export function adjustTrackedStock(
  currentStock: number | null,
  stockChange: number
): number | null {
  if (currentStock === null) return null;
  if (
    !Number.isSafeInteger(currentStock) ||
    currentStock < 0 ||
    currentStock > MAX_INTEGER ||
    !Number.isSafeInteger(stockChange)
  )
    throw new RangeError("A quantidade de estoque é inválida.");
  const nextStock = currentStock + stockChange;
  if (nextStock < 0) throw new RangeError("Estoque insuficiente.");
  if (nextStock > MAX_INTEGER)
    throw new RangeError("A quantidade excede o limite de estoque.");
  return nextStock;
}

export function calculateSaleLine(
  product: ProductPricing,
  quantity: number,
  commissionsEnabled: boolean
): CalculatedSaleLine {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10_000)
    throw new RangeError("A quantidade deve ser um inteiro entre 1 e 10.000.");
  if (
    !Number.isInteger(product.priceCents) ||
    product.priceCents < 0 ||
    product.priceCents > MAX_INTEGER
  )
    throw new RangeError("O preço do produto é inválido.");
  const totalCents = product.priceCents * quantity;
  if (!Number.isSafeInteger(totalCents) || totalCents > MAX_INTEGER)
    throw new RangeError("O total da venda excede o limite permitido.");

  const commissionMode = commissionsEnabled
    ? product.commissionMode
    : "none";
  const commissionValue = commissionMode === "none" ? 0 : product.commissionValue;
  if (
    !Number.isInteger(commissionValue) ||
    commissionValue < 0 ||
    (commissionMode === "percent" && commissionValue > 10_000) ||
    commissionValue > MAX_INTEGER
  )
    throw new RangeError("A configuração de comissão é inválida.");
  const perUnitCommissionCents =
    commissionMode === "percent"
      ? Math.round((product.priceCents * commissionValue) / 10_000)
      : commissionMode === "fixed"
        ? commissionValue
        : 0;
  const commissionCents = perUnitCommissionCents * quantity;
  if (!Number.isSafeInteger(commissionCents) || commissionCents > MAX_INTEGER)
    throw new RangeError("A comissão excede o limite permitido.");
  return {
    totalCents,
    commissionMode,
    commissionValue,
    commissionCents,
  };
}

export function sumSaleLines(lines: readonly CalculatedSaleLine[]) {
  const totals = lines.reduce(
    (sum, line) => ({
      totalCents: sum.totalCents + line.totalCents,
      commissionCents: sum.commissionCents + line.commissionCents,
    }),
    { totalCents: 0, commissionCents: 0 }
  );
  if (
    !Number.isSafeInteger(totals.totalCents) ||
    totals.totalCents > MAX_INTEGER ||
    !Number.isSafeInteger(totals.commissionCents) ||
    totals.commissionCents > MAX_INTEGER
  )
    throw new RangeError("O total da venda excede o limite permitido.");
  return totals;
}

export function expectedClosureSalesCents(
  fuelSalesCents: number,
  productSalesCents: number
) {
  const expected = fuelSalesCents + productSalesCents;
  if (
    !Number.isSafeInteger(expected) ||
    expected < 0 ||
    expected > MAX_INTEGER
  )
    throw new RangeError("O total esperado excede o limite permitido.");
  return expected;
}

export function calculateSalesGoalProgress(
  salesCents: number,
  targetCents: number,
  daysRemaining: number
) {
  if (
    !Number.isSafeInteger(salesCents) ||
    salesCents < 0 ||
    !Number.isSafeInteger(targetCents) ||
    targetCents < 0 ||
    !Number.isSafeInteger(daysRemaining) ||
    daysRemaining < 0
  )
    throw new RangeError("Os valores de progresso da meta são inválidos.");
  const remainingCents = Math.max(0, targetCents - salesCents);
  return {
    remainingCents,
    dailyRequiredCents:
      remainingCents > 0 && daysRemaining > 0
        ? Math.ceil(remainingCents / daysRemaining)
        : 0,
  };
}

export function buildSalesGoalTrend(
  dailySales: { date: string; salesCents: number }[],
  targetCents: number,
  daysInMonth: number
) {
  if (
    !Number.isSafeInteger(targetCents) ||
    targetCents < 0 ||
    !Number.isInteger(daysInMonth) ||
    daysInMonth < 28 ||
    daysInMonth > 31 ||
    dailySales.length > daysInMonth
  )
    throw new RangeError("Os valores da série da meta são inválidos.");

  let cumulativeSalesCents = 0;
  return dailySales.map((day, index) => {
    const dayNumber = Number(day.date.slice(-2));
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(day.date) ||
      dayNumber !== index + 1 ||
      dayNumber > daysInMonth ||
      !Number.isSafeInteger(day.salesCents) ||
      day.salesCents < 0
    )
      throw new RangeError("Os valores diários de venda são inválidos.");
    cumulativeSalesCents += day.salesCents;
    if (!Number.isSafeInteger(cumulativeSalesCents) || cumulativeSalesCents > MAX_INTEGER)
      throw new RangeError("O acumulado do gráfico excede o limite permitido.");
    return {
      day: dayNumber,
      cumulativeSalesCents,
      expectedSalesCents:
        targetCents > 0
          ? Math.round((targetCents * (index + 1)) / daysInMonth)
          : null,
    };
  });
}
