import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { stockMovements } from "../../drizzle/schema.pg";
import { FUEL_INVOICE_KEY } from "../../shared/nfe.fixtures";
import { createIntegrationHarness, integrationEnabled } from "./harness";

describe.skipIf(!integrationEnabled)("entradas de combustível com NF-e", () => {
  it("persiste a chave e rejeita duplicidades por unidade e tanque", async () => {
    const harness = await createIntegrationHarness();
    const admin = await harness.bootstrapAdmin();
    const caller = await harness.as(admin);
    const tankInput = {
      fuelType: "diesel_s10" as const,
      capacityTotalLiters: 15_000,
      operationalCapacityLiters: 14_000,
      minimumStockLiters: 1_000,
      initialStockLiters: 0,
      stockStartDate: "2026-12-17",
      replenishmentLeadDays: 2,
      safetyReserveLiters: 500,
      nearMinimumPercent: 20,
      autonomyWarningDays: 5,
      autonomyCriticalDays: 2,
      discrepancyAlertPercent: 1,
      staleAfterDays: 7,
    };
    const tank = await caller.inventory.createTank({
      ...tankInput,
      name: "Tanque diesel S10",
      code: "NFE-S10-A",
    });
    const otherTank = await caller.inventory.createTank({
      ...tankInput,
      name: "Tanque diesel S10 reserva",
      code: "NFE-S10-B",
    });
    const receiptInput = {
      tankId: tank.id,
      supplier: "Distribuidora de teste",
      occurredAt: "2026-12-17T15:00:00.000Z",
      quantityLiters: 1_000,
      acquisitionValueCents: 610_000,
      idempotencyKey: "12a0ec10-493a-4d41-88f6-233d87d85f74",
      invoiceAccessKey: FUEL_INVOICE_KEY,
    };

    const first = await caller.inventory.createReceipt(receiptInput);
    expect(first).toEqual({ id: first.id, duplicate: false });
    const [stored] = await harness.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.id, first.id));
    expect(stored.invoiceAccessKey).toBe(FUEL_INVOICE_KEY);
    expect(stored.movementType).toBe("receipt");

    await expect(
      caller.inventory.createReceipt({
        ...receiptInput,
        idempotencyKey: "94478db9-5ea2-4397-a17c-6a5c9c4fcbb9",
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Esta nota fiscal já foi lançada para este tanque.",
    });

    const secondTank = await caller.inventory.createReceipt({
      ...receiptInput,
      tankId: otherTank.id,
      idempotencyKey: "2ebf9d4b-7d0b-487b-a9c4-8bd206d4e0d6",
    });
    expect(secondTank.duplicate).toBe(false);
    const [storedOther] = await harness.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.id, secondTank.id));
    expect(storedOther.invoiceAccessKey).toBe(FUEL_INVOICE_KEY);
    expect(storedOther.tankId).toBe(otherTank.id);

    const invalidKey = `${FUEL_INVOICE_KEY.slice(0, 43)}${FUEL_INVOICE_KEY[43] === "9" ? "0" : "9"}`;
    await expect(
      caller.inventory.createReceipt({
        ...receiptInput,
        idempotencyKey: "f7752c36-c0a5-4c13-8f29-cace8d37a60c",
        invoiceAccessKey: invalidKey,
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Chave de acesso inválida.",
    });
    await expect(
      caller.inventory.lookupInvoice({ accessKey: invalidKey })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Chave de acesso inválida.",
    });
  });
});
