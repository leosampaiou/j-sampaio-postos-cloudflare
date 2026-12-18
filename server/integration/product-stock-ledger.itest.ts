import { describe, expect, it } from "vitest";
import { createIntegrationHarness, integrationEnabled } from "./harness";

describe.skipIf(!integrationEnabled)("ledger de estoque de produtos", () => {
  it("registra saldo inicial, ajuste e entrada idempotente no histórico da unidade", async () => {
    const harness = await createIntegrationHarness();
    const admin = await harness.bootstrapAdmin();
    const caller = await harness.as(admin);
    const product = await caller.products.save({
      barcode: "LEDGER-001",
      name: "Produto de teste de estoque",
      priceCents: 1_500,
      stockQuantity: 5,
    });

    await caller.products.save({
      id: product.id,
      barcode: product.barcode,
      name: product.name,
      brand: product.brand,
      category: product.category,
      specification: product.specification,
      priceCents: product.priceCents,
      stockQuantity: 7,
      stockReason: "Contagem física do estoque.",
      commissionMode: product.commissionMode,
      commissionValue: product.commissionValue,
    });

    const entry = {
      idempotencyKey: "b9d50a1e-9e11-44cc-88cb-3101deed7b9d",
      productId: product.id,
      quantity: 4,
      movementDate: "2026-12-17",
      unitCostCents: 725,
      supplier: "Fornecedor de teste",
      reference: "NF-TESTE-001",
      notes: "Entrada unitária para integração.",
    };
    expect(await caller.products.recordStockEntry(entry)).toEqual({ success: true });
    expect(await caller.products.recordStockEntry(entry)).toEqual({
      success: true,
      repeated: true,
    });
    await expect(
      caller.products.recordStockEntry({ ...entry, quantity: 5 })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const untrackedProduct = await caller.products.save({
      barcode: "LEDGER-002",
      name: "Produto inicialmente sem controle",
      priceCents: 800,
    });
    const untrackedEntry = await caller.products.recordStockEntry({
      idempotencyKey: "e0d1a9b0-14a8-4f14-b885-6464f3c080f5",
      productId: untrackedProduct.id,
      quantity: 3,
      movementDate: "2026-12-17",
    });
    expect(untrackedEntry).toEqual({ success: true });

    const [saved] = (await caller.products.list()).filter(row => row.id === product.id);
    expect(saved.stockQuantity).toBe(11);
    const [trackedFromEntry] = (await caller.products.list()).filter(
      row => row.id === untrackedProduct.id
    );
    expect(trackedFromEntry.stockQuantity).toBe(3);

    const history = await caller.products.stockHistory();
    expect(history.filter(row => row.productId === product.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          movementType: "opening_balance",
          quantityDelta: 5,
          stockBefore: 0,
          stockAfter: 5,
        }),
        expect.objectContaining({
          movementType: "adjustment",
          quantityDelta: 2,
          stockBefore: 5,
          stockAfter: 7,
        }),
        expect.objectContaining({
          movementType: "entry",
          quantityDelta: 4,
          stockBefore: 7,
          stockAfter: 11,
          unitCostCents: 725,
          supplier: "Fornecedor de teste",
          reference: "NF-TESTE-001",
          notes: "Entrada unitária para integração.",
          createdByName: admin.user.fullName,
        }),
      ])
    );
    expect(
      history.find(row => row.productId === untrackedProduct.id)
    ).toMatchObject({
      movementType: "entry",
      quantityDelta: 3,
      stockBefore: 0,
      stockAfter: 3,
    });
  });
});
