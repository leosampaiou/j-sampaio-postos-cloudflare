import { describe, expect, it } from "vitest";
import {
  MINIMUM_AUTONOMY_SAMPLE_DAYS,
  aggregateClosureSalesByTank,
  aggregateClosureWriteoffsByTank,
  autonomyInDays,
  billableClosureLiters,
  calendarDaysInclusive,
  classifyStockHealth,
  consolidateClosureStockMovements,
  summarizeTankSalesWindow,
  suggestedReplenishmentLiters,
  type TankSalesRecord,
} from "./inventory";

const shifts = ["manha", "noite"] as const;
const assignment = (pumpId: number, tankId: number, effectiveAt: string) => ({
  pumpId,
  tankId,
  effectiveAt,
});

function completeDay(
  date: string,
  firstClosureId: number,
  litersByShift: readonly [number, number],
  options: {
    pumpId?: number;
    fuelType?: string;
    otherPumpLiters?: number;
    otherPumpFuelType?: string;
  } = {}
): TankSalesRecord[] {
  const pumpId = options.pumpId ?? 1;
  const fuelType = options.fuelType ?? "gasolina_comum";
  return shifts.flatMap((shift, index) => {
    const finalizedAt = new Date(
      `${date}T${shift === "manha" ? "16:00:00" : "01:00:00"}.000Z`
    );
    if (shift === "noite") finalizedAt.setUTCDate(finalizedAt.getUTCDate() + 1);
    const rows: TankSalesRecord[] = [
      {
        closureId: firstClosureId + index,
        pumpId,
        fuelType,
        closureDate: date,
        shift,
        finalizedAt,
        liters: litersByShift[index],
      },
    ];
    if (options.otherPumpLiters !== undefined)
      rows.push({
        closureId: firstClosureId + index,
        pumpId: 2,
        fuelType: options.otherPumpFuelType ?? fuelType,
        closureDate: date,
        shift,
        finalizedAt,
        liters: options.otherPumpLiters,
      });
    return rows;
  });
}

describe("inventory estimates", () => {
  it("uses three complete days as the threshold for adequate sample quality", () => {
    expect(MINIMUM_AUTONOMY_SAMPLE_DAYS).toBe(3);
  });

  it("does not invent autonomy when daily average is zero", () => {
    expect(autonomyInDays(8500, 0)).toBeNull();
  });

  it("counts calendar days in a valid range", () => {
    expect(calendarDaysInclusive("2026-11-15", "2026-11-21")).toBe(7);
    expect(calendarDaysInclusive("2026-11-20", "2026-11-21")).toBe(2);
    expect(calendarDaysInclusive("2026-11-22", "2026-11-21")).toBe(0);
    expect(calendarDaysInclusive("invalid", "2026-11-21")).toBe(0);
  });

  it("averages the correct fuel and currently assigned pump only on complete days", () => {
    const sales = [
      ...completeDay("2026-11-19", 1, [30, 30], { otherPumpLiters: 900 }),
      ...completeDay("2026-11-20", 4, [40, 40], { otherPumpLiters: 900 }),
      ...completeDay("2026-11-21", 7, [30, 30], {
        otherPumpLiters: 700,
        otherPumpFuelType: "diesel_s10",
      }),
    ];
    const summary = summarizeTankSalesWindow(
      sales,
      [1],
      [assignment(1, 10, "2026-11-01T00:00:00.000Z")],
      10,
      "gasolina_comum",
      "2026-11-15",
      "2026-11-21",
      "2026-11-19"
    );

    expect(summary.availableDays).toBe(3);
    expect(summary.records).toBe(6);
    expect(summary.totalLiters).toBe(200);
    expect(summary.averageDailyLiters).toBeCloseTo(200 / 3);
    expect(autonomyInDays(900, summary.averageDailyLiters)).toBeCloseTo(13.5);
  });

  it("uses a day with one valid closure and sums all closures on another day", () => {
    const incomplete = completeDay("2026-11-19", 1, [100, 100]).filter(
      row => row.shift !== "noite"
    );
    const summary = summarizeTankSalesWindow(
      [...incomplete, ...completeDay("2026-11-20", 4, [30, 30])],
      [1],
      [assignment(1, 10, "2026-11-01T00:00:00.000Z")],
      10,
      "gasolina_comum",
      "2026-11-19",
      "2026-11-20",
      "2026-11-19",
      1
    );

    expect(summary.coveredDays).toBe(2);
    expect(summary.totalLiters).toBe(160);
    expect(summary.averageDailyLiters).toBe(80);
  });

  it("counts multiple valid closures even when they have the same shift", () => {
    const duplicatedShift = completeDay("2026-11-19", 1, [30, 30]).map(
      (row, index) => (index === 1 ? { ...row, shift: "manha" } : row)
    );
    const summary = summarizeTankSalesWindow(
      duplicatedShift,
      [1],
      [assignment(1, 10, "2026-11-01T00:00:00.000Z")],
      10,
      "gasolina_comum",
      "2026-11-19",
      "2026-11-19",
      "2026-11-19",
      1
    );

    expect(summary.coveredDays).toBe(1);
    expect(summary.totalLiters).toBe(60);
    expect(summary.averageDailyLiters).toBe(60);
  });

  it("includes morning, afternoon and night closures in the same day's sales", () => {
    const twoClosures = completeDay("2026-11-19", 1, [30, 40]);
    const afternoonClosure = {
      ...twoClosures[0],
      closureId: 3,
      shift: "tarde",
      finalizedAt: new Date("2026-11-19T19:00:00.000Z"),
      liters: 900,
    };
    const summary = summarizeTankSalesWindow(
      [...twoClosures, afternoonClosure],
      [1],
      [assignment(1, 10, "2026-11-01T00:00:00.000Z")],
      10,
      "gasolina_comum",
      "2026-11-19",
      "2026-11-19",
      "2026-11-19",
      1
    );

    expect(summary.coveredDays).toBe(1);
    expect(summary.records).toBe(3);
    expect(summary.totalLiters).toBe(970);
    expect(summary.averageDailyLiters).toBe(970);
  });

  it("uses only the closures assigned to a tank at each closure timestamp", () => {
    const history = [
      assignment(1, 10, "2026-11-01T00:00:00.000Z"),
      assignment(1, 20, "2026-11-20T12:00:00.000Z"),
      assignment(1, 10, "2026-11-21T23:00:00.000Z"),
    ];
    const sales = [
      ...completeDay("2026-11-19", 1, [20, 20]),
      ...completeDay("2026-11-20", 4, [20, 500]),
      ...completeDay("2026-11-21", 7, [500, 500]),
    ];
    const summary = summarizeTankSalesWindow(
      sales,
      [1],
      history,
      10,
      "gasolina_comum",
      "2026-11-19",
      "2026-11-21",
      "2026-11-19",
      1
    );

    expect(summary.coveredDays).toBe(2);
    expect(summary.totalLiters).toBe(540);
    expect(summary.averageDailyLiters).toBe(270);
  });

  it("counts recorded zero-sales days but does not divide by zero", () => {
    const sales = [
      ...completeDay("2026-11-19", 1, [0, 0]),
      ...completeDay("2026-11-20", 4, [0, 0]),
      ...completeDay("2026-11-21", 7, [0, 0]),
    ];
    const summary = summarizeTankSalesWindow(
      sales,
      [1],
      [assignment(1, 10, "2026-11-01T00:00:00.000Z")],
      10,
      "gasolina_comum",
      "2026-11-19",
      "2026-11-21",
      "2026-11-19"
    );

    expect(summary.coveredDays).toBe(3);
    expect(summary.averageDailyLiters).toBe(0);
    expect(autonomyInDays(1000, summary.averageDailyLiters)).toBeNull();
  });

  it("estimates from fewer than three complete days and marks the sample as low confidence", () => {
    const summary = summarizeTankSalesWindow(
      [
        ...completeDay("2026-11-20", 1, [50, 50]),
        ...completeDay("2026-11-21", 3, [50, 50]),
      ],
      [1],
      [assignment(1, 10, "2026-11-01T00:00:00.000Z")],
      10,
      "gasolina_comum",
      "2026-11-15",
      "2026-11-21",
      "2026-11-20"
    );

    expect(summary.coveredDays).toBe(2);
    expect(summary.averageDailyLiters).toBe(100);
    expect(summary.minimumSampleReached).toBe(false);
    expect(autonomyInDays(8500, summary.averageDailyLiters)).toBe(85);
  });

  it("does not invent an average before the tank stock start date", () => {
    const summary = summarizeTankSalesWindow(
      completeDay("2026-11-21", 1, [100, 100]),
      [1],
      [assignment(1, 10, "2026-11-01T00:00:00.000Z")],
      10,
      "gasolina_comum",
      "2026-11-15",
      "2026-11-21",
      "2026-11-22"
    );
    expect(summary.availableDays).toBe(0);
    expect(summary.records).toBe(0);
    expect(summary.averageDailyLiters).toBe(0);
  });

  it("does not treat the wrong fuel as tank sales", () => {
    const summary = summarizeTankSalesWindow(
      completeDay("2026-11-19", 1, [100, 100], {
        fuelType: "diesel_s10",
      }),
      [1],
      [assignment(1, 10, "2026-11-01T00:00:00.000Z")],
      10,
      "gasolina_comum",
      "2026-11-19",
      "2026-11-19",
      "2026-11-19",
      1
    );
    expect(summary.coveredDays).toBe(0);
    expect(summary.averageDailyLiters).toBe(0);
  });

  it("calculates fractional autonomy from available stock and real average", () => {
    expect(autonomyInDays(8500, 1500)).toBeCloseTo(5.6667, 3);
  });

  it("caps replenishment at operational capacity", () => {
    expect(
      suggestedReplenishmentLiters({
        stockLiters: 900,
        operationalCapacityLiters: 1000,
        minimumLiters: 300,
        averageDailyLiters: 200,
        leadDays: 4,
        safetyReserveLiters: 200,
      })
    ).toBe(100);
  });

  it("returns no replenishment while stock is above the reorder point", () => {
    expect(
      suggestedReplenishmentLiters({
        stockLiters: 950,
        operationalCapacityLiters: 1000,
        minimumLiters: 300,
        averageDailyLiters: 100,
        leadDays: 2,
        safetyReserveLiters: 100,
      })
    ).toBe(0);
  });

  it("marks critical stock and physical divergence distinctly", () => {
    expect(
      classifyStockHealth({
        stockLiters: 100,
        minimumLiters: 120,
        nearMinimumPercent: 15,
        autonomyDays: 5,
        warningAutonomyDays: 3,
        criticalAutonomyDays: 2,
        stale: false,
        discrepancyPercent: null,
        discrepancyAlertPercent: 2,
      })
    ).toBe("critico");
    expect(
      classifyStockHealth({
        stockLiters: 500,
        minimumLiters: 120,
        nearMinimumPercent: 15,
        autonomyDays: 5,
        warningAutonomyDays: 3,
        criticalAutonomyDays: 2,
        stale: false,
        discrepancyPercent: 2.5,
        discrepancyAlertPercent: 2,
      })
    ).toBe("critico");
    expect(
      classifyStockHealth({
        stockLiters: 500,
        minimumLiters: 120,
        nearMinimumPercent: 15,
        autonomyDays: 2.5,
        warningAutonomyDays: 3,
        criticalAutonomyDays: 2,
        stale: true,
        discrepancyPercent: null,
        discrepancyAlertPercent: 2,
      })
    ).toBe("atencao");
  });
});

describe("closure stock movement consolidation", () => {
  it("counts only billed liters in sales and dashboard volume metrics", () => {
    expect(billableClosureLiters("15.000", "2.500")).toBe(12.5);
    expect(billableClosureLiters("15.000")).toBe(15);
    expect(billableClosureLiters("15.000", "15.000")).toBe(0);
    expect(billableClosureLiters("15.000", "16.000")).toBe(0);
  });

  it("sums nozzle sales by compatible tank within the tank's stock period", () => {
    const totals = aggregateClosureSalesByTank([
      {
        tankId: 10,
        liters: "32.125",
        fuelType: "gasolina_comum",
        tankFuelType: "gasolina_comum",
        closureDate: "2026-11-20",
        stockStartDate: "2026-11-01",
      },
      {
        tankId: 10,
        liters: 20,
        fuelType: "gasolina_comum",
        tankFuelType: "gasolina_comum",
        closureDate: "2026-11-20",
        stockStartDate: "2026-11-01",
      },
      {
        tankId: 20,
        liters: 14.5,
        fuelType: "diesel_s10",
        tankFuelType: "diesel_s10",
        closureDate: "2026-11-20",
        stockStartDate: "2026-11-01",
      },
      {
        tankId: 30,
        liters: 100,
        fuelType: "gasolina_comum",
        tankFuelType: "diesel_s10",
        closureDate: "2026-11-20",
        stockStartDate: "2026-11-01",
      },
      {
        tankId: 40,
        liters: 100,
        fuelType: "gasolina_comum",
        tankFuelType: "gasolina_comum",
        closureDate: "2026-10-31",
        stockStartDate: "2026-11-01",
      },
    ]);

    expect([...totals]).toEqual([
      [10, -52.125],
      [20, -14.5],
    ]);
  });

  it("splits commercial sales and non-sale writeoffs without double-deducting physical volume", () => {
    const rows = [
      {
        tankId: 10,
        liters: "15.000",
        nonSaleLiters: "2.500",
        fuelType: "gasolina_comum",
        tankFuelType: "gasolina_comum",
        closureDate: "2026-11-20",
        stockStartDate: "2026-11-01",
      },
    ];
    const sales = aggregateClosureSalesByTank(rows);
    const writeoffs = aggregateClosureWriteoffsByTank(rows);

    expect([...sales]).toEqual([[10, -12.5]]);
    expect([...writeoffs]).toEqual([[10, -2.5]]);
    expect([...sales.values(), ...writeoffs.values()].reduce((sum, value) => sum + value, 0)).toBe(-15);
  });

  it("keeps sale and writeoff components distinct while preserving the physical total", () => {
    const occurredAt = new Date("2026-11-20T17:00:00.000Z");
    const movements = consolidateClosureStockMovements([
      {
        id: 10,
        tankId: 4,
        sourceClosureId: 88,
        sourcePumpId: null,
        sourceKey: "closure:88:revision:1:sync:0:component:sale:tank:4",
        movementType: "sale",
        quantityLiters: "-12.500",
        occurredAt,
      },
      {
        id: 11,
        tankId: 4,
        sourceClosureId: 88,
        sourcePumpId: null,
        sourceKey: "closure:88:revision:1:sync:0:component:non_sale:tank:4",
        movementType: "writeoff",
        quantityLiters: "-2.500",
        occurredAt,
      },
    ]);

    expect(movements).toHaveLength(2);
    expect(movements.map(row => row.movementType)).toEqual(["sale", "writeoff"]);
    expect(movements.reduce((sum, row) => sum + Number(row.quantityLiters), 0)).toBe(-15);
  });

  it("summarizes legacy per-nozzle ledger rows by closure, tank and revision", () => {
    const occurredAt = new Date("2026-11-20T17:00:00.000Z");
    const rows = [
      {
        id: 1,
        tankId: 10,
        sourceClosureId: null,
        sourcePumpId: null,
        sourceKey: "opening:10",
        movementType: "opening",
        quantityLiters: "500.000",
        occurredAt,
      },
      {
        id: 2,
        tankId: 10,
        sourceClosureId: 7,
        sourcePumpId: 1,
        sourceKey: "closure:7:revision:1:pump:1:tank:10",
        movementType: "sale",
        quantityLiters: "-32.000",
        occurredAt,
      },
      {
        id: 3,
        tankId: 10,
        sourceClosureId: 7,
        sourcePumpId: 2,
        sourceKey: "closure:7:revision:1:pump:2:tank:10",
        movementType: "sale",
        quantityLiters: "-18.500",
        occurredAt,
      },
      {
        id: 4,
        tankId: 10,
        sourceClosureId: 7,
        sourcePumpId: 2,
        sourceKey: "closure:7:revision:2:pump:2:tank:10",
        movementType: "correction",
        quantityLiters: "5.000",
        occurredAt: new Date("2026-11-21T17:00:00.000Z"),
      },
    ];

    const summarized = consolidateClosureStockMovements(rows);
    const closureMovements = summarized.filter(
      row => row.sourceClosureId === 7
    );

    expect(closureMovements).toHaveLength(2);
    expect(closureMovements[0]).toMatchObject({
      movementType: "sale",
      quantityLiters: "-50.500",
      sourcePumpId: null,
    });
    expect(closureMovements[1]).toMatchObject({
      movementType: "correction",
      quantityLiters: "5.000",
      sourcePumpId: null,
    });
    expect(summarized[0]).toMatchObject({
      sourceClosureId: null,
      quantityLiters: "500.000",
    });
  });
});
