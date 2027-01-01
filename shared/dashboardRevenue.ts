export type DashboardRevenueClosure = {
  id: number;
  closureDate: string;
  salesCents: number;
  productSalesCents: number;
};

export type DashboardProductSale = {
  closureId: number | null;
  closureDate: string;
  totalCents: number;
};

export function aggregateDashboardRevenue(
  closures: readonly DashboardRevenueClosure[],
  productSales: readonly DashboardProductSale[]
) {
  const productSalesByClosure = new Map<number, number>();
  const salesByDay = new Map<string, number>();

  for (const sale of productSales) {
    if (sale.closureId !== null) {
      productSalesByClosure.set(
        sale.closureId,
        (productSalesByClosure.get(sale.closureId) ?? 0) + sale.totalCents
      );
    }
  }

  let closureSalesCents = 0;
  let legacyProductSalesCents = 0;
  for (const closure of closures) {
    closureSalesCents += closure.salesCents;
    const legacyProductSales = Math.max(
      0,
      closure.productSalesCents - (productSalesByClosure.get(closure.id) ?? 0)
    );
    legacyProductSalesCents += legacyProductSales;
    salesByDay.set(
      closure.closureDate,
      (salesByDay.get(closure.closureDate) ?? 0) +
        closure.salesCents +
        legacyProductSales
    );
  }

  const productSalesCents = productSales.reduce(
    (sum, sale) => sum + sale.totalCents,
    legacyProductSalesCents
  );
  for (const sale of productSales) {
    salesByDay.set(
      sale.closureDate,
      (salesByDay.get(sale.closureDate) ?? 0) + sale.totalCents
    );
  }

  return {
    salesCents: closureSalesCents + productSalesCents,
    productSalesCents,
    byDay: [...salesByDay]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([date, salesCents]) => ({ date, salesCents })),
  };
}
