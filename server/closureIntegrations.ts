import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import {
  auditEvents,
  closureNozzles,
  closureParticipants,
  closures,
  discrepancyAllocations,
  discrepancyCases,
  employees,
  fuelPumps,
  fuelTanks,
  stockMovements,
  tankPumpAssignments,
} from "../drizzle/schema.pg";
import { allocateCentsByShare } from "../shared/discrepancyAllocation";
import {
  aggregateClosureSalesByTank,
  aggregateClosureWriteoffsByTank,
  roundLiters,
} from "../shared/inventory";

const amountOf = (value: unknown) => Number(value ?? 0);

export async function syncFinalizedClosure(
  tx: any,
  input: { closureId: number; unitId: number; userId: number }
) {
  const [closure] = await tx
    .select()
    .from(closures)
    .where(
      and(eq(closures.id, input.closureId), eq(closures.unitId, input.unitId))
    )
    .limit(1);
  if (!closure)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Fechamento não encontrado durante a integração.",
    });
  if (closure.deletedAt || closure.status !== "finalizado")
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "Somente fechamentos ativos e finalizados podem gerar movimentos de estoque.",
    });

  const nozzles = await tx
    .select()
    .from(closureNozzles)
    .where(eq(closureNozzles.closureId, closure.id));
  const allTanks = await tx
    .select()
    .from(fuelTanks)
    .where(eq(fuelTanks.unitId, input.unitId));
  const activeTanks = allTanks.filter(
    (tank: (typeof allTanks)[number]) => tank.active
  );

  // Until a manager configures any tank, preserve the current closing workflow without manufacturing stock.
  if (allTanks.length) {
    const nozzleRows = nozzles as Array<typeof closureNozzles.$inferSelect>;
    const pumpIds = [...new Set(nozzleRows.map(nozzle => nozzle.pumpId))].sort(
      (left, right) => left - right
    );
    for (const pumpId of pumpIds) {
      const [lockedPump] = await tx
        .select({ id: fuelPumps.id })
        .from(fuelPumps)
        .where(
          and(eq(fuelPumps.id, pumpId), eq(fuelPumps.unitId, input.unitId))
        )
        .limit(1)
        .for("update");
      if (!lockedPump)
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "Um bico do fechamento não pertence mais a esta unidade. Nenhuma baixa foi gravada.",
        });
    }
    const assignments = await tx
      .select()
      .from(tankPumpAssignments)
      .where(eq(tankPumpAssignments.unitId, input.unitId));
    const assignmentByPump = new Map<number, (typeof assignments)[number]>(
      assignments.map((item: (typeof assignments)[number]) => [
        item.pumpId,
        item,
      ])
    );
    const tankById = new Map<number, (typeof activeTanks)[number]>(
      activeTanks.map((tank: (typeof activeTanks)[number]) => [tank.id, tank])
    );
    const invalidNonSale = nozzles.find((nozzle: (typeof nozzles)[number]) => {
      const nonSaleLiters = amountOf(nozzle.nonSaleLiters);
      return (
        nonSaleLiters < 0 ||
        nonSaleLiters > amountOf(nozzle.liters) ||
        (nonSaleLiters > 0 && !nozzle.nonSaleReason?.trim())
      );
    });
    if (invalidNonSale)
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: `${invalidNonSale.pumpNumber}: revise os litros não vendidos e informe o motivo antes de finalizar.`,
      });
    const missing = nozzles.filter(
      (nozzle: (typeof nozzles)[number]) =>
        amountOf(nozzle.liters) > 0 &&
        (() => {
          const assignment = assignmentByPump.get(nozzle.pumpId);
          const tank = assignment ? tankById.get(assignment.tankId) : undefined;
          return !assignment || !tank || tank.fuelType !== nozzle.fuelType;
        })()
    );
    if (missing.length) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: `Configure um tanque compatível para: ${missing.map((nozzle: (typeof nozzles)[number]) => nozzle.pumpNumber).join(", ")}. Nenhuma baixa foi gravada.`,
      });
    }

    const closureRows = nozzles.flatMap((nozzle: (typeof nozzles)[number]) => {
        const assignment = assignmentByPump.get(nozzle.pumpId);
        const tank = assignment ? tankById.get(assignment.tankId) : undefined;
        if (!assignment || !tank || tank.fuelType !== nozzle.fuelType)
          return [];
        return [
          {
            tankId: tank.id,
            liters: amountOf(nozzle.liters),
            nonSaleLiters: amountOf(nozzle.nonSaleLiters),
            fuelType: nozzle.fuelType,
            tankFuelType: tank.fuelType,
            closureDate: closure.closureDate,
            stockStartDate: tank.stockStartDate,
            pumpNumber: nozzle.pumpNumber,
            nonSaleReason: nozzle.nonSaleReason,
          },
        ];
      });
    const desiredSalesByTank = aggregateClosureSalesByTank(closureRows);
    const desiredWriteoffsByTank = aggregateClosureWriteoffsByTank(closureRows);
    const writeoffNotesByTank = new Map<number, string[]>();
    for (const row of closureRows) {
      if (row.nonSaleLiters <= 0 || row.closureDate < row.stockStartDate) continue;
      const reason = row.nonSaleReason?.trim() || "Motivo não informado";
      const entries = writeoffNotesByTank.get(row.tankId) ?? [];
      entries.push(`${row.pumpNumber}: ${row.nonSaleLiters.toFixed(3)} L — ${reason}`);
      writeoffNotesByTank.set(row.tankId, entries);
    }
    const previousTankRows = await tx
      .select({ tankId: stockMovements.tankId })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.unitId, input.unitId),
          eq(stockMovements.sourceClosureId, closure.id)
        )
      );
    const tankIds = [
      ...new Set([
        ...desiredSalesByTank.keys(),
        ...desiredWriteoffsByTank.keys(),
        ...previousTankRows.map(
          (movement: { tankId: number }) => movement.tankId
        ),
      ]),
    ].sort((a, b) => a - b);

    // Lock every current and historical tank in stable order before reconciling.
    for (const tankId of tankIds) {
      const [lockedTank] = await tx
        .select({ id: fuelTanks.id })
        .from(fuelTanks)
        .where(
          and(eq(fuelTanks.id, tankId), eq(fuelTanks.unitId, input.unitId))
        )
        .limit(1)
        .for("update");
      if (!lockedTank)
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "Um tanque relacionado ao fechamento não pertence mais a esta unidade. Nenhuma baixa foi gravada.",
        });
    }

    const previous = await tx
      .select()
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.unitId, input.unitId),
          eq(stockMovements.sourceClosureId, closure.id)
        )
      );
    const priorSalesByTank = new Map<number, number>();
    const priorWriteoffsByTank = new Map<number, number>();
    for (const movement of previous) {
      const target = movement.sourceKey.includes(":component:non_sale:")
        ? priorWriteoffsByTank
        : priorSalesByTank;
      target.set(
        movement.tankId,
        roundLiters(
          (target.get(movement.tankId) ?? 0) + amountOf(movement.quantityLiters)
        )
      );
    }
    const syncSequence = previous.length;
    const components = [
      {
        key: "sale" as const,
        prior: priorSalesByTank,
        desired: desiredSalesByTank,
      },
      {
        key: "non_sale" as const,
        prior: priorWriteoffsByTank,
        desired: desiredWriteoffsByTank,
      },
    ];
    for (const component of components) {
      const tankIdsToReconcile = new Set([
        ...component.prior.keys(),
        ...component.desired.keys(),
      ]);
      for (const tankId of tankIdsToReconcile) {
        const current = component.prior.get(tankId) ?? 0;
        const desired = component.desired.get(tankId) ?? 0;
        const delta = roundLiters(desired - current);
        if (Math.abs(delta) < 0.0005) continue;
        const notes =
          component.key === "sale"
            ? delta < 0
              ? `Baixa de ${Math.abs(delta).toFixed(3)} L vendidos no fechamento ${closure.closureDate} (${closure.shift}).`
              : `Correção de ${delta.toFixed(3)} L na baixa de vendas do fechamento ${closure.closureDate} (${closure.shift}).`
            : delta < 0
              ? `Baixa não comercial autorizada pelo fechamento ${closure.closureDate} (${closure.shift}): ${(writeoffNotesByTank.get(tankId) ?? []).join("; ")}.`
              : `Correção/estorno de ${delta.toFixed(3)} L da baixa não comercial do fechamento ${closure.closureDate} (${closure.shift}).`;
        const [movement] = await tx
          .insert(stockMovements)
          .values({
            unitId: input.unitId,
            tankId,
            movementType:
              delta < 0
                ? component.key === "sale"
                  ? "sale"
                  : "writeoff"
                : "correction",
            quantityLiters: delta.toFixed(3),
            sourceKey: `closure:${closure.id}:revision:${closure.revision}:sync:${syncSequence}:component:${component.key}:tank:${tankId}`,
            sourceClosureId: closure.id,
            sourcePumpId: null,
            notes,
            occurredAt: closure.finalizedAt ?? new Date(),
            createdBy: input.userId,
          })
          .returning({ id: stockMovements.id });
        if (component.key === "non_sale" && delta < 0)
          await tx.insert(auditEvents).values({
            unitId: input.unitId,
            userId: input.userId,
            targetType: "stock_movement",
            targetId: movement.id,
            action: "authorized_writeoff",
            reason: notes,
          });
      }
    }
  }

  const existingCases = await tx
    .select()
    .from(discrepancyCases)
    .where(eq(discrepancyCases.closureId, closure.id))
    .limit(1);
  const existingCase = existingCases[0];
  if (closure.result === "sobra" || closure.result === "falta") {
    const amountCents = Math.abs(closure.differenceCents);
    const participantRows = await tx
      .select({ participant: closureParticipants })
      .from(closureParticipants)
      .innerJoin(employees, eq(closureParticipants.employeeId, employees.id))
      .where(
        and(
          eq(closureParticipants.closureId, closure.id),
          eq(employees.unitId, input.unitId)
        )
      );
    const documentedParticipants: (typeof closureParticipants.$inferSelect)[] =
      participantRows.map(
        (row: { participant: typeof closureParticipants.$inferSelect }) =>
          row.participant
      );
    const allocatedShares: ReturnType<typeof allocateCentsByShare> =
      documentedParticipants.length
        ? (() => {
            try {
              return allocateCentsByShare(
                amountCents,
                documentedParticipants.map(person => ({
                  employeeId: person.employeeId,
                  sharePercent: person.sharePercent,
                }))
              );
            } catch {
              throw new TRPCError({
                code: "CONFLICT",
                message:
                  "O rateio explícito do fechamento precisa totalizar 100% entre funcionários desta unidade antes da análise da divergência.",
              });
            }
          })()
        : [];

    let caseId: number;
    let caseRevision = closure.revision;
    if (!existingCase) {
      const [inserted] = await tx
        .insert(discrepancyCases)
        .values({
          unitId: input.unitId,
          closureId: closure.id,
          closureRevision: caseRevision,
          type: closure.result,
          amountCents,
          status: "pendente_analise",
          justification: closure.notes || null,
        })
        .returning({ id: discrepancyCases.id });
      caseId = inserted.id;
      await tx.insert(auditEvents).values({
        unitId: input.unitId,
        userId: input.userId,
        targetType: "discrepancy_case",
        targetId: caseId,
        action: "created",
        field: "closureRevision",
        beforeValue: null,
        afterValue: String(caseRevision),
        reason: documentedParticipants.length
          ? "Ocorrência vinculada ao fechamento; rateio explícito preservado."
          : "Ocorrência vinculada ao fechamento sem rateio individual documentado.",
      });
    } else {
      caseId = existingCase.id;
      const priorAllocations = await tx
        .select({
          employeeId: discrepancyAllocations.employeeId,
          allocatedCents: discrepancyAllocations.allocatedCents,
        })
        .from(discrepancyAllocations)
        .where(
          and(
            eq(discrepancyAllocations.caseId, caseId),
            eq(
              discrepancyAllocations.closureRevision,
              existingCase.closureRevision
            )
          )
        );
      const priorMap = new Map<number, number>(
        priorAllocations.map(
          (row: { employeeId: number; allocatedCents: number }) => [
            Number(row.employeeId),
            Number(row.allocatedCents),
          ]
        )
      );
      const nextMap = new Map<number, number>(
        allocatedShares.map(person => [
          person.employeeId,
          person.allocatedCents,
        ])
      );
      const allocationChanged =
        priorMap.size !== nextMap.size ||
        [...priorMap].some(
          ([employeeId, cents]) => nextMap.get(employeeId) !== cents
        );
      const changed =
        existingCase.type !== closure.result ||
        existingCase.amountCents !== amountCents ||
        existingCase.closureRevision !== closure.revision ||
        allocationChanged;
      caseRevision = changed ? closure.revision : existingCase.closureRevision;
      const reviewNotes = changed
        ? [
            existingCase.reviewNotes,
            `Fechamento corrigido na revisão ${closure.revision}; análise e decisões de folha anteriores permanecem somente no histórico da revisão ${existingCase.closureRevision}.`,
          ]
            .filter(Boolean)
            .join("\n")
        : existingCase.reviewNotes;
      await tx
        .update(discrepancyCases)
        .set({
          closureRevision: caseRevision,
          type: closure.result,
          amountCents,
          justification: closure.notes || existingCase.justification,
          status: changed ? "pendente_analise" : existingCase.status,
          decisionBy: changed ? null : existingCase.decisionBy,
          decisionAt: changed ? null : existingCase.decisionAt,
          reviewNotes,
        })
        .where(eq(discrepancyCases.id, caseId));
      if (changed) {
        await tx.insert(auditEvents).values({
          unitId: input.unitId,
          userId: input.userId,
          targetType: "discrepancy_case",
          targetId: caseId,
          action: "analysis_reopened_for_revision",
          field: "closureRevision",
          beforeValue: String(existingCase.closureRevision),
          afterValue: String(caseRevision),
          reason:
            "A correção invalidou a análise anterior; as decisões de folha anteriores foram preservadas e não se aplicam à revisão atual.",
        });
      }
    }

    for (const participant of allocatedShares) {
      await tx
        .insert(discrepancyAllocations)
        .values({
          caseId,
          employeeId: participant.employeeId,
          closureRevision: caseRevision,
          allocatedCents: participant.allocatedCents,
        })
        .onConflictDoUpdate({
          target: [
            discrepancyAllocations.caseId,
            discrepancyAllocations.closureRevision,
            discrepancyAllocations.employeeId,
          ],
          set: { allocatedCents: participant.allocatedCents },
        });
    }
  } else if (existingCase && existingCase.status !== "cancelada_por_correcao") {
    await tx
      .update(discrepancyCases)
      .set({
        closureRevision: closure.revision,
        status: "cancelada_por_correcao",
        decisionBy: input.userId,
        decisionAt: new Date(),
        reviewNotes: [
          existingCase.reviewNotes,
          `Ocorrência preservada; fechamento corrigido na revisão ${closure.revision} e diferença removida. Decisões anteriores permanecem somente no histórico da revisão ${existingCase.closureRevision}.`,
        ]
          .filter(Boolean)
          .join("\n"),
      })
      .where(eq(discrepancyCases.id, existingCase.id));
    await tx.insert(auditEvents).values({
      unitId: input.unitId,
      userId: input.userId,
      targetType: "discrepancy_case",
      targetId: existingCase.id,
      action: "cancelled_by_closure_correction",
      field: "closureRevision",
      beforeValue: String(existingCase.closureRevision),
      afterValue: String(closure.revision),
      reason:
        "Fechamento corrigido; ocorrência e decisões anteriores preservadas para auditoria.",
    });
  }
}
