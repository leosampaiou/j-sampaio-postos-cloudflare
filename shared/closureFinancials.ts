/** Calcula a diferença das vendas do turno, excluindo recebimentos de notas anteriores. */
export function calculateClosureDifferenceCents({
  receivedCents,
  notesReceiptsCents = 0,
  salesCents,
  productSalesCents = 0,
}: {
  receivedCents: number;
  notesReceiptsCents?: number;
  salesCents: number;
  productSalesCents?: number;
}): number {
  return receivedCents - notesReceiptsCents - salesCents - productSalesCents;
}
