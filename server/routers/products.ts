import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gte, isNotNull, isNull, lte, or, sql, sum } from "drizzle-orm";
import { z } from "zod";
import {
  appUsers,
  auditEvents,
  closures,
  closureParticipants,
  employees,
  productSaleItems,
  productSales,
  productSalesGoals,
  productStockMovements,
  products,
  unitSettings,
} from "../../drizzle/schema.pg";
import { businessDateInSaoPaulo, businessTimeInSaoPaulo, isValidCalendarDate, lastDayOfMonth, shiftInSaoPaulo } from "../../shared/businessDate";
import { calculateClosureDifferenceCents } from "../../shared/closureFinancials";
import { calendarDaysInclusive } from "../../shared/inventory";
import { adjustTrackedStock, calculateSalesGoalProgress, calculateSaleLine, sumSaleLines } from "../../shared/productSales";
import {
  productStockEntryInputSchema,
  stockAfterDelta,
} from "../../shared/productStock";
import { managerProcedure, protectedProcedure, router } from "../_core/trpc";

const MAX_INTEGER = 2_147_483_647;
const positiveId = z.number().int().positive().max(MAX_INTEGER);
const dateSchema = z.string().refine(isValidCalendarDate, "Data inválida.");
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Informe um mês válido.");
const shiftSchema = z.enum(["manha", "tarde", "noite"]);
const commissionModeSchema = z.enum(["none", "percent", "fixed"]);
const commissionSettingKey = "productCommissionsEnabled";

function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: string }).code === "23505";
}

function classify(differenceCents: number, toleranceCents: number) {
  return Math.abs(differenceCents) <= toleranceCents
    ? "conferido" as const
    : differenceCents > 0
      ? "sobra" as const
      : "falta" as const;
}

function checkedTotal(value: number, message: string) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_INTEGER)
    throw new TRPCError({ code: "BAD_REQUEST", message });
  return value;
}

function checkedDifference(value: number, message: string) {
  if (!Number.isSafeInteger(value) || Math.abs(value) > MAX_INTEGER)
    throw new TRPCError({ code: "BAD_REQUEST", message });
  return value;
}

function normalizedStockEntry(input: z.infer<typeof productStockEntryInputSchema>) {
  return {
    productId: input.productId,
    quantity: input.quantity,
    movementDate: input.movementDate,
    unitCostCents: input.unitCostCents ?? null,
    supplier: input.supplier?.trim() || null,
    reference: input.reference?.trim() || null,
    notes: input.notes?.trim() || null,
  };
}

function stockEntryMatches(
  movement: Pick<typeof productStockMovements.$inferSelect,
    "productId" | "quantityDelta" | "movementDate" | "unitCostCents" | "supplier" | "reference" | "notes">,
  input: ReturnType<typeof normalizedStockEntry>
) {
  return movement.productId === input.productId &&
    movement.quantityDelta === input.quantity &&
    movement.movementDate === input.movementDate &&
    movement.unitCostCents === input.unitCostCents &&
    movement.supplier === input.supplier &&
    movement.reference === input.reference &&
    movement.notes === input.notes;
}

export const productsRouter = router({
  currentShift: protectedProcedure.query(() => {
    const now = new Date();
    return {
      date: businessDateInSaoPaulo(now),
      time: businessTimeInSaoPaulo(now),
      shift: shiftInSaoPaulo(now),
    };
  }),

  catalog: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db.select().from(products).where(and(
      eq(products.unitId, ctx.user.unitId),
      eq(products.active, true)
    )).orderBy(asc(products.name)).limit(2_000);
    return rows.map(({ commissionMode, commissionValue, ...product }) => product);
  }),

  slot: protectedProcedure.input(z.object({ date: dateSchema, shift: shiftSchema }))
    .query(async ({ input, ctx }) => {
      if (ctx.user.role === "frentista") {
        const [closure] = await ctx.db.select().from(closures).where(and(
          eq(closures.unitId, ctx.user.unitId),
          eq(closures.closureDate, input.date),
          eq(closures.shift, input.shift),
          isNull(closures.deletedAt)
        )).limit(1);
        if (!closure) {
          if (input.date !== businessDateInSaoPaulo())
            throw new TRPCError({ code: "FORBIDDEN", message: "Frentistas só podem consultar vendas do turno atual ou de um fechamento ao qual tenham acesso." });
        } else if (closure.createdBy !== ctx.user.id) {
          const ownEmployees = await ctx.db.select({ id: employees.id }).from(employees).where(and(
            eq(employees.unitId, ctx.user.unitId),
            eq(employees.linkedUserId, ctx.user.id)
          ));
          const ownIds = ownEmployees.map(employee => employee.id);
          const primaryMatch = ownIds.includes(closure.employeeId);
          const [participation] = ownIds.length ? await ctx.db.select({ id: closureParticipants.id })
            .from(closureParticipants).where(and(
              eq(closureParticipants.closureId, closure.id),
              or(...ownIds.map(id => eq(closureParticipants.employeeId, id)))!
            )).limit(1) : [];
          if (!primaryMatch && !participation)
            throw new TRPCError({ code: "FORBIDDEN", message: "Você não tem acesso às vendas deste fechamento." });
        }
      }
      const rows = await ctx.db.select({ sale: productSales, item: productSaleItems })
        .from(productSales)
        .innerJoin(productSaleItems, eq(productSaleItems.saleId, productSales.id))
        .where(and(
          eq(productSales.unitId, ctx.user.unitId),
          eq(productSales.closureDate, input.date),
          eq(productSales.shift, input.shift),
          isNull(productSales.canceledAt)
        ))
        .orderBy(desc(productSales.createdAt), asc(productSaleItems.id));
      return {
        totalCents: checkedTotal(
          rows.reduce((sum, row) => sum + row.item.totalCents, 0),
          "O total de produtos excede o limite permitido."
        ),
        items: rows.map(({ sale, item }) => ({
          saleId: sale.id,
          item,
        })),
      };
    }),

  list: managerProcedure.query(async ({ ctx }) => ctx.db.select().from(products)
    .where(eq(products.unitId, ctx.user.unitId))
    .orderBy(asc(products.name))
    .limit(2_000)),

  stockHistory: managerProcedure.query(async ({ ctx }) => ctx.db.select({
    id: productStockMovements.id,
    productId: productStockMovements.productId,
    productName: products.name,
    barcode: products.barcode,
    movementType: productStockMovements.movementType,
    quantityDelta: productStockMovements.quantityDelta,
    stockBefore: productStockMovements.stockBefore,
    stockAfter: productStockMovements.stockAfter,
    unitCostCents: productStockMovements.unitCostCents,
    movementDate: productStockMovements.movementDate,
    supplier: productStockMovements.supplier,
    reference: productStockMovements.reference,
    notes: productStockMovements.notes,
    createdByName: appUsers.fullName,
    createdAt: productStockMovements.createdAt,
  }).from(productStockMovements)
    .innerJoin(products, eq(productStockMovements.productId, products.id))
    .innerJoin(appUsers, eq(productStockMovements.createdBy, appUsers.id))
    .where(eq(productStockMovements.unitId, ctx.user.unitId))
    .orderBy(desc(productStockMovements.createdAt), desc(productStockMovements.id))
    .limit(300)),

  recordStockEntry: managerProcedure.input(productStockEntryInputSchema)
    .mutation(async ({ input, ctx }) => {
      const entry = normalizedStockEntry(input);
      const repeatedEntry = async () => {
        const [movement] = await ctx.db.select().from(productStockMovements).where(and(
          eq(productStockMovements.unitId, ctx.user.unitId),
          eq(productStockMovements.idempotencyKey, input.idempotencyKey)
        )).limit(1);
        if (!movement) return null;
        if (!stockEntryMatches(movement, entry))
          throw new TRPCError({ code: "CONFLICT", message: "A chave de idempotência já foi usada com dados diferentes." });
        return { success: true as const, repeated: true as const };
      };

      try {
        return await ctx.db.transaction(async tx => {
          const [existing] = await tx.select().from(productStockMovements).where(and(
            eq(productStockMovements.unitId, ctx.user.unitId),
            eq(productStockMovements.idempotencyKey, input.idempotencyKey)
          )).limit(1);
          if (existing) {
            if (!stockEntryMatches(existing, entry))
              throw new TRPCError({ code: "CONFLICT", message: "A chave de idempotência já foi usada com dados diferentes." });
            return { success: true as const, repeated: true as const };
          }

          const [product] = await tx.select().from(products).where(and(
            eq(products.id, input.productId), eq(products.unitId, ctx.user.unitId)
          )).limit(1).for("update");
          if (!product) throw new TRPCError({ code: "NOT_FOUND", message: "Produto não encontrado nesta unidade." });
          const stockBefore = product.stockQuantity ?? 0;
          let stockAfter: number;
          try {
            stockAfter = stockAfterDelta(stockBefore, input.quantity);
          } catch (error) {
            if (error instanceof RangeError)
              throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
            throw error;
          }
          await tx.update(products).set({ stockQuantity: stockAfter, updatedAt: new Date() })
            .where(eq(products.id, product.id));
          await tx.insert(productStockMovements).values({
            unitId: ctx.user.unitId,
            productId: product.id,
            movementType: "entry",
            quantityDelta: input.quantity,
            stockBefore,
            stockAfter,
            movementDate: input.movementDate,
            unitCostCents: entry.unitCostCents,
            supplier: entry.supplier,
            reference: entry.reference,
            notes: entry.notes,
            createdBy: ctx.user.id,
            idempotencyKey: input.idempotencyKey,
          });
          await tx.insert(auditEvents).values({
            unitId: ctx.user.unitId,
            userId: ctx.user.id,
            targetType: "product",
            targetId: product.id,
            action: "product_stock_entry",
            field: "stockQuantity",
            beforeValue: product.stockQuantity === null ? null : String(stockBefore),
            afterValue: String(stockAfter),
            reason: entry.notes ?? entry.reference ?? entry.supplier,
          });
          return { success: true as const };
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          const repeated = await repeatedEntry();
          if (repeated) return repeated;
        }
        throw error;
      }
    }),

  commissionStatus: protectedProcedure.query(async ({ ctx }) => {
    const [setting] = await ctx.db.select({ value: unitSettings.settingValue })
      .from(unitSettings).where(and(
        eq(unitSettings.unitId, ctx.user.unitId),
        eq(unitSettings.settingKey, commissionSettingKey)
      )).limit(1);
    return { enabled: setting?.value === "true" };
  }),

  myDashboard: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.role !== "frentista")
      throw new TRPCError({ code: "FORBIDDEN", message: "Este resumo está disponível apenas na conta do frentista." });
    const today = businessDateInSaoPaulo();
    const month = today.slice(0, 7);
    const monthStart = `${month}-01`;
    const monthEnd = lastDayOfMonth(today);
    const [employee] = await ctx.db.select({ id: employees.id })
      .from(employees).where(and(
        eq(employees.unitId, ctx.user.unitId),
        eq(employees.linkedUserId, ctx.user.id),
        eq(employees.active, true)
      )).limit(1);
    if (!employee)
      return {
        employeeLinked: false,
        month,
        salesCents: 0,
        commissionCents: 0,
        units: 0,
        salesCount: 0,
        dailySales: [],
        targetCents: 0,
        remainingCents: 0,
        daysRemaining: calendarDaysInclusive(today, monthEnd),
        dailyRequiredCents: 0,
      };
    const salesCondition = and(
      eq(productSales.unitId, ctx.user.unitId),
      eq(productSales.employeeId, employee.id),
      gte(productSales.closureDate, monthStart),
      lte(productSales.closureDate, today),
      isNull(productSales.canceledAt)
    );
      const [sales, items, goals] = await Promise.all([
      ctx.db.select({
        id: productSales.id,
        closureDate: productSales.closureDate,
        totalCents: productSales.totalCents,
        commissionCents: productSales.commissionCents,
      }).from(productSales).where(salesCondition),
      ctx.db.select({ quantity: productSaleItems.quantity })
        .from(productSaleItems)
        .innerJoin(productSales, eq(productSaleItems.saleId, productSales.id))
        .where(salesCondition),
      ctx.db.select({ targetCents: productSalesGoals.targetCents })
        .from(productSalesGoals).where(and(
          eq(productSalesGoals.unitId, ctx.user.unitId),
          eq(productSalesGoals.employeeId, employee.id),
          eq(productSalesGoals.month, month)
        )).limit(1),
    ]);
    const salesCents = checkedTotal(
      sales.reduce((sum, sale) => sum + sale.totalCents, 0),
      "O total de vendas do mês excede o limite permitido."
    );
    const commissionCents = checkedTotal(
      sales.reduce((sum, sale) => sum + sale.commissionCents, 0),
      "O total de comissões do mês excede o limite permitido."
    );
    const units = checkedTotal(
      items.reduce((sum, item) => sum + item.quantity, 0),
      "A quantidade de produtos vendidos excede o limite permitido."
    );
    const targetCents = goals[0]?.targetCents ?? 0;
    const daysRemaining = calendarDaysInclusive(today, monthEnd);
    const salesByDate = new Map<string, number>();
    for (const sale of sales) {
      salesByDate.set(
        sale.closureDate,
        (salesByDate.get(sale.closureDate) ?? 0) + sale.totalCents
      );
    }
    const daysElapsed = Number(today.slice(-2));
    const dailySales = Array.from({ length: daysElapsed }, (_, index) => {
      const date = `${month}-${String(index + 1).padStart(2, "0")}`;
      return { date, salesCents: salesByDate.get(date) ?? 0 };
    });
    const progress = calculateSalesGoalProgress(
      salesCents,
      targetCents,
      daysRemaining
    );
    return {
      employeeLinked: true,
      month,
      salesCents,
      commissionCents,
      units,
      salesCount: sales.length,
      dailySales,
      targetCents,
      remainingCents: progress.remainingCents,
      daysRemaining,
      dailyRequiredCents: progress.dailyRequiredCents,
    };
  }),

  salesGoals: managerProcedure.input(z.object({ month: monthSchema }))
    .query(async ({ input, ctx }) => {
      const monthStart = `${input.month}-01`;
      const monthEnd = lastDayOfMonth(monthStart);
      const monthlySales = ctx.db.select({
        employeeId: productSales.employeeId,
        salesCents: sum(productSales.totalCents).mapWith(Number).as("salesCents"),
      }).from(productSales)
        .where(and(
          eq(productSales.unitId, ctx.user.unitId),
          gte(productSales.closureDate, monthStart),
          lte(productSales.closureDate, monthEnd),
          isNull(productSales.canceledAt)
        ))
        .groupBy(productSales.employeeId)
        .as("monthlyProductSales");
      const goals = await ctx.db.select({
        employeeId: employees.id,
        employeeName: employees.fullName,
        targetCents: productSalesGoals.targetCents,
        salesCents: sql<number>`coalesce(${monthlySales.salesCents}, 0)`.mapWith(Number),
      }).from(employees)
        .innerJoin(appUsers, eq(employees.linkedUserId, appUsers.id))
        .leftJoin(productSalesGoals, and(
          eq(productSalesGoals.unitId, ctx.user.unitId),
          eq(productSalesGoals.employeeId, employees.id),
          eq(productSalesGoals.month, input.month)
        ))
        .leftJoin(monthlySales, eq(employees.id, monthlySales.employeeId))
        .where(and(
          eq(employees.unitId, ctx.user.unitId),
          eq(employees.active, true),
          eq(appUsers.role, "frentista"),
          eq(appUsers.active, true)
        ))
        .orderBy(asc(employees.fullName));
      return goals.map(goal => ({
        ...goal,
        salesCents: checkedTotal(
          goal.salesCents,
          `As vendas mensais de ${goal.employeeName} excedem o limite permitido.`
        ),
      }));
    }),

  setSalesGoal: managerProcedure.input(z.object({
    employeeId: positiveId,
    month: monthSchema,
    targetCents: z.number().int().min(0).max(MAX_INTEGER),
  })).mutation(async ({ input, ctx }) => {
    const now = new Date();
    return ctx.db.transaction(async tx => {
      const [employee] = await tx.select({ id: employees.id })
        .from(employees)
        .innerJoin(appUsers, eq(employees.linkedUserId, appUsers.id))
        .where(and(
          eq(employees.id, input.employeeId),
          eq(employees.unitId, ctx.user.unitId),
          eq(employees.active, true),
          eq(appUsers.role, "frentista"),
          eq(appUsers.active, true)
        )).limit(1);
      if (!employee)
        throw new TRPCError({ code: "NOT_FOUND", message: "Frentista ativo não encontrado nesta unidade." });
      const [previous] = await tx.select({
        id: productSalesGoals.id,
        targetCents: productSalesGoals.targetCents,
      }).from(productSalesGoals).where(and(
        eq(productSalesGoals.unitId, ctx.user.unitId),
        eq(productSalesGoals.employeeId, input.employeeId),
        eq(productSalesGoals.month, input.month)
      )).limit(1).for("update");
      const [saved] = await tx.insert(productSalesGoals).values({
        unitId: ctx.user.unitId,
        employeeId: input.employeeId,
        month: input.month,
        targetCents: input.targetCents,
        createdBy: ctx.user.id,
        updatedBy: ctx.user.id,
        createdAt: now,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: [productSalesGoals.unitId, productSalesGoals.employeeId, productSalesGoals.month],
        set: {
          targetCents: input.targetCents,
          updatedBy: ctx.user.id,
          updatedAt: now,
        },
      }).returning({ id: productSalesGoals.id });
      await tx.insert(auditEvents).values({
        unitId: ctx.user.unitId,
        userId: ctx.user.id,
        targetType: "productSalesGoal",
        targetId: saved.id,
        action: "monthly_sales_goal_set",
        field: "targetCents",
        beforeValue: String(previous?.targetCents ?? 0),
        afterValue: String(input.targetCents),
        reason: `Meta de vendas de produtos para ${input.month}.`,
      });
      return { success: true, targetCents: input.targetCents };
    });
  }),

  save: managerProcedure.input(z.object({
    id: positiveId.optional(),
    barcode: z.string().trim().min(1).max(80),
    name: z.string().trim().min(1).max(160),
    brand: z.string().trim().max(120).nullable().optional(),
    category: z.string().trim().max(120).nullable().optional(),
    specification: z.string().trim().max(240).nullable().optional(),
    priceCents: z.number().int().min(0).max(MAX_INTEGER),
    stockQuantity: z.number().int().min(0).max(MAX_INTEGER).optional(),
    stockReason: z.string().trim().min(5).max(1000).optional(),
    commissionMode: commissionModeSchema.default("none"),
    commissionValue: z.number().int().min(0).max(MAX_INTEGER).default(0),
  }).superRefine((input, issue) => {
    if (input.commissionMode === "none" && input.commissionValue !== 0)
      issue.addIssue({ code: "custom", path: ["commissionValue"], message: "Comissão desativada deve ter valor zero." });
    if (input.commissionMode === "fixed" && input.commissionValue > MAX_INTEGER)
      issue.addIssue({ code: "custom", path: ["commissionValue"], message: "Valor de comissão inválido." });
    if (input.commissionMode === "percent" && input.commissionValue > 10_000)
      issue.addIssue({ code: "custom", path: ["commissionValue"], message: "A comissão percentual deve estar entre 0 e 10.000 pontos-base." });
  })).mutation(async ({ input, ctx }) => {
    const values = {
      unitId: ctx.user.unitId,
      barcode: input.barcode,
      name: input.name,
      brand: input.brand?.trim() || null,
      category: input.category?.trim() || null,
      specification: input.specification?.trim() || null,
      priceCents: input.priceCents,
      commissionMode: input.commissionMode,
      commissionValue: input.commissionMode === "none" ? 0 : input.commissionValue,
      updatedAt: new Date(),
    };
    try {
      return await ctx.db.transaction(async tx => {
        let productId = input.id;
        let previous: typeof products.$inferSelect | undefined;
        if (productId) {
          [previous] = await tx.select().from(products).where(and(
            eq(products.id, productId), eq(products.unitId, ctx.user.unitId)
          )).limit(1).for("update");
          if (!previous) throw new TRPCError({ code: "NOT_FOUND" });
          const stockQuantity = input.stockQuantity ?? previous.stockQuantity;
          await tx.update(products).set({ ...values, stockQuantity }).where(eq(products.id, productId));
          if (previous.stockQuantity !== stockQuantity) {
            if (!input.stockReason)
              throw new TRPCError({ code: "BAD_REQUEST", message: "Informe o motivo do ajuste de estoque (mínimo 5 caracteres)." });
            if (stockQuantity === null)
              throw new TRPCError({ code: "CONFLICT", message: "O saldo do produto não pode ser removido por ajuste." });
            await tx.insert(auditEvents).values({
              unitId: ctx.user.unitId,
              userId: ctx.user.id,
              targetType: "product",
              targetId: productId,
              action: "product_stock_adjusted",
              field: "stockQuantity",
              beforeValue: previous.stockQuantity === null ? null : String(previous.stockQuantity),
              afterValue: String(stockQuantity),
              reason: input.stockReason,
            });
            const stockBefore = previous.stockQuantity ?? 0;
            await tx.insert(productStockMovements).values({
              unitId: ctx.user.unitId,
              productId,
              movementType: "adjustment",
              quantityDelta: stockQuantity - stockBefore,
              stockBefore,
              stockAfter: stockQuantity,
              movementDate: businessDateInSaoPaulo(),
              notes: input.stockReason,
              createdBy: ctx.user.id,
              idempotencyKey: `adjustment:${productId}:${crypto.randomUUID()}`,
            });
          }
        } else {
          const [created] = await tx.insert(products).values({
            ...values,
            stockQuantity: input.stockQuantity ?? null,
            createdBy: ctx.user.id,
          }).returning({ id: products.id });
          productId = created.id;
          if (input.stockQuantity !== undefined) {
            await tx.insert(productStockMovements).values({
              unitId: ctx.user.unitId,
              productId,
              movementType: "opening_balance",
              quantityDelta: input.stockQuantity,
              stockBefore: 0,
              stockAfter: input.stockQuantity,
              movementDate: businessDateInSaoPaulo(),
              createdBy: ctx.user.id,
              idempotencyKey: `opening:${productId}`,
            });
          }
        }
        await tx.insert(auditEvents).values({
          unitId: ctx.user.unitId,
          userId: ctx.user.id,
          targetType: "product",
          targetId: productId,
          action: previous ? "product_updated" : "product_created",
          field: "catalog",
          beforeValue: previous ? JSON.stringify({ barcode: previous.barcode, name: previous.name, priceCents: previous.priceCents, stockQuantity: previous.stockQuantity, commissionMode: previous.commissionMode, commissionValue: previous.commissionValue }) : null,
          afterValue: JSON.stringify({ ...values, stockQuantity: input.stockQuantity ?? previous?.stockQuantity ?? null }),
          reason: null,
        });
        const [saved] = await tx.select().from(products).where(eq(products.id, productId)).limit(1);
        return saved;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new TRPCError({ code: "CONFLICT", message: "Já existe produto com este código de barras nesta unidade." });
      throw error;
    }
  }),

  setActive: managerProcedure.input(z.object({ id: positiveId, active: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db.transaction(async tx => {
        const [product] = await tx.select().from(products).where(and(
          eq(products.id, input.id), eq(products.unitId, ctx.user.unitId)
        )).limit(1).for("update");
        if (!product) throw new TRPCError({ code: "NOT_FOUND" });
        if (product.active === input.active) return;
        await tx.update(products).set({ active: input.active, updatedAt: new Date() }).where(eq(products.id, input.id));
        await tx.insert(auditEvents).values({
          unitId: ctx.user.unitId,
          userId: ctx.user.id,
          targetType: "product",
          targetId: input.id,
          action: input.active ? "product_activated" : "product_deactivated",
          field: "active",
          beforeValue: String(product.active),
          afterValue: String(input.active),
          reason: null,
        });
      });
      return { success: true };
    }),

  setCommissionsEnabled: managerProcedure.input(z.object({ enabled: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db.transaction(async tx => {
        const [previous] = await tx.select().from(unitSettings).where(and(
          eq(unitSettings.unitId, ctx.user.unitId),
          eq(unitSettings.settingKey, commissionSettingKey)
        )).limit(1).for("update");
        await tx.insert(unitSettings).values({
          unitId: ctx.user.unitId,
          settingKey: commissionSettingKey,
          settingValue: String(input.enabled),
          updatedBy: ctx.user.id,
          updatedAt: new Date(),
        }).onConflictDoUpdate({
          target: [unitSettings.unitId, unitSettings.settingKey],
          set: { settingValue: String(input.enabled), updatedBy: ctx.user.id, updatedAt: new Date() },
        });
        await tx.insert(auditEvents).values({
          unitId: ctx.user.unitId,
          userId: ctx.user.id,
          targetType: "unitSettings",
          targetId: ctx.user.unitId,
          action: "product_commission_setting_changed",
          field: commissionSettingKey,
          beforeValue: previous?.settingValue ?? "false",
          afterValue: String(input.enabled),
          reason: null,
        });
      });
      return { enabled: input.enabled };
    }),

  createSale: protectedProcedure.input(z.object({
    closureDate: dateSchema,
    shift: shiftSchema.optional(),
    idempotencyKey: z.string().uuid(),
    items: z.array(z.object({ productId: positiveId, quantity: z.number().int().min(1).max(10_000) })).min(1).max(100),
  })).mutation(async ({ input, ctx }) => {
    if (input.closureDate !== businessDateInSaoPaulo())
      throw new TRPCError({ code: "BAD_REQUEST", message: "As vendas devem ser registradas na data operacional atual." });
    if (ctx.user.role === "frentista" && input.shift)
      throw new TRPCError({ code: "FORBIDDEN", message: "A seleção manual de turno está disponível somente para gerente e administrador." });
    const itemIds = input.items.map(item => item.productId);
    if (new Set(itemIds).size !== itemIds.length)
      throw new TRPCError({ code: "BAD_REQUEST", message: "Consolide as quantidades de cada produto antes de confirmar." });
    try {
      return await ctx.db.transaction(async tx => {
        const [existingSale] = await tx.select({
          id: productSales.id,
          totalCents: productSales.totalCents,
          shift: productSales.shift,
        })
          .from(productSales).where(and(
            eq(productSales.unitId, ctx.user.unitId),
            eq(productSales.idempotencyKey, input.idempotencyKey)
          )).limit(1);
        if (existingSale) return { ...existingSale, repeated: true };

        const shift = ctx.user.role === "frentista"
          ? shiftInSaoPaulo()
          : input.shift ?? shiftInSaoPaulo();

        const [employee] = await tx.select().from(employees).where(and(
          eq(employees.unitId, ctx.user.unitId),
          eq(employees.linkedUserId, ctx.user.id),
          eq(employees.active, true)
        )).limit(1);
        if (!employee)
          throw new TRPCError({ code: "FORBIDDEN", message: "Sua conta precisa estar vinculada a um funcionário ativo desta unidade para registrar vendas." });

        const [closure] = await tx.select().from(closures).where(and(
          eq(closures.unitId, ctx.user.unitId),
          eq(closures.closureDate, input.closureDate),
          eq(closures.shift, shift),
          isNull(closures.deletedAt)
        )).limit(1).for("update");
        if (!closure) {
          const [archived] = await tx.select({ id: closures.id }).from(closures).where(and(
            eq(closures.unitId, ctx.user.unitId),
            eq(closures.closureDate, input.closureDate),
            eq(closures.shift, shift),
            isNotNull(closures.deletedAt)
          )).limit(1);
          if (archived)
            throw new TRPCError({ code: "CONFLICT", message: "O turno foi arquivado; não são aceitas novas vendas." });
        }
        if (closure && closure.status !== "rascunho" && closure.status !== "reaberto")
          throw new TRPCError({ code: "CONFLICT", message: "O fechamento deste turno já foi enviado ou finalizado; não são aceitas novas vendas." });

        const catalog = await tx.select().from(products).where(and(
          eq(products.unitId, ctx.user.unitId),
          eq(products.active, true),
          or(...itemIds.map(id => eq(products.id, id)))!
        )).orderBy(asc(products.id)).for("update");
        if (catalog.length !== itemIds.length)
          throw new TRPCError({ code: "BAD_REQUEST", message: "Um ou mais produtos não estão ativos nesta unidade." });
        const [commissionSetting] = await tx.select({ value: unitSettings.settingValue }).from(unitSettings).where(and(
          eq(unitSettings.unitId, ctx.user.unitId),
          eq(unitSettings.settingKey, commissionSettingKey)
        )).limit(1);
        const commissionsEnabled = commissionSetting?.value === "true";
        const calculated = input.items.map(item => {
          const product = catalog.find(candidate => candidate.id === item.productId)!;
          if (product.stockQuantity !== null && item.quantity > product.stockQuantity)
            throw new TRPCError({ code: "BAD_REQUEST", message: `Estoque insuficiente de ${product.name}. Disponível: ${product.stockQuantity}.` });
          return {
            item,
            product,
            stockDebited: product.stockQuantity !== null,
            values: calculateSaleLine(product, item.quantity, commissionsEnabled),
          };
        });
        const totals = sumSaleLines(calculated.map(line => line.values));
        const [sale] = await tx.insert(productSales).values({
          unitId: ctx.user.unitId,
          closureId: closure?.id ?? null,
          closureDate: input.closureDate,
          shift,
          userId: ctx.user.id,
          employeeId: employee.id,
          sellerName: employee.fullName,
          idempotencyKey: input.idempotencyKey,
          totalCents: totals.totalCents,
          commissionCents: totals.commissionCents,
        }).returning({ id: productSales.id, totalCents: productSales.totalCents, shift: productSales.shift });
        for (const { item, product, stockDebited } of calculated) {
          if (!stockDebited) continue;
          if (product.stockQuantity === null)
            throw new TRPCError({ code: "CONFLICT", message: "O estoque do produto deixou de ser rastreado durante a venda." });
          const stockBefore = product.stockQuantity;
          const stockQuantity = adjustTrackedStock(stockBefore, -item.quantity)!;
          await tx.update(products).set({ stockQuantity, updatedAt: new Date() }).where(eq(products.id, product.id));
          await tx.insert(productStockMovements).values({
            unitId: ctx.user.unitId,
            productId: product.id,
            movementType: "sale",
            quantityDelta: -item.quantity,
            stockBefore,
            stockAfter: stockQuantity,
            movementDate: input.closureDate,
            reference: `Venda #${sale.id}`,
            saleId: sale.id,
            createdBy: ctx.user.id,
            idempotencyKey: `sale:${sale.id}:product:${product.id}`,
          });
          await tx.insert(auditEvents).values({
            unitId: ctx.user.unitId,
            userId: ctx.user.id,
            targetType: "product",
            targetId: product.id,
            action: "product_stock_sale",
            field: "stockQuantity",
            beforeValue: String(product.stockQuantity),
            afterValue: String(stockQuantity),
            reason: `Baixa automática da venda #${sale.id}.`,
          });
        }
        await tx.insert(productSaleItems).values(calculated.map(({ item, product, values }) => ({
          saleId: sale.id,
          productId: product.id,
          barcodeSnapshot: product.barcode,
          nameSnapshot: product.name,
          brandSnapshot: product.brand,
          categorySnapshot: product.category,
          specificationSnapshot: product.specification,
          quantity: item.quantity,
          stockDebited: product.stockQuantity !== null,
          unitPriceCents: product.priceCents,
          totalCents: values.totalCents,
          commissionMode: values.commissionMode,
          commissionValue: values.commissionValue,
          commissionCents: values.commissionCents,
        })));
        if (closure) {
          const existingRows = await tx.select({ totalCents: productSales.totalCents }).from(productSales).where(and(
            eq(productSales.closureId, closure.id), isNull(productSales.canceledAt)
          ));
          const productSalesCents = checkedTotal(
            existingRows.reduce((sum, row) => sum + row.totalCents, 0),
            "O total de produtos do fechamento excede o limite permitido."
          );
          const differenceCents = checkedDifference(
            calculateClosureDifferenceCents({
              receivedCents: closure.receivedCents,
              notesReceiptsCents: closure.notesReceiptsCents,
              salesCents: closure.salesCents,
              productSalesCents,
            }),
            "A diferença do fechamento excede o limite permitido."
          );
          await tx.update(closures).set({
            productSalesCents,
            differenceCents,
            result: classify(differenceCents, closure.toleranceCents),
            revision: closure.revision + 1,
            updatedAt: new Date(),
          }).where(eq(closures.id, closure.id));
        }
        await tx.insert(auditEvents).values({
          unitId: ctx.user.unitId,
          userId: ctx.user.id,
          targetType: "productSale",
          targetId: sale.id,
          action: "product_sale_created",
          field: "totalCents",
          beforeValue: null,
          afterValue: String(sale.totalCents),
          reason: null,
        });
        return { ...sale, repeated: false };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const [replayed] = await ctx.db.select({
          id: productSales.id,
          totalCents: productSales.totalCents,
          shift: productSales.shift,
        }).from(productSales).where(and(
          eq(productSales.unitId, ctx.user.unitId), eq(productSales.idempotencyKey, input.idempotencyKey)
        )).limit(1);
        if (replayed) return { ...replayed, repeated: true };
      }
      throw error;
    }
  }),

  updateSaleQuantity: managerProcedure.input(z.object({
    itemId: positiveId,
    quantity: z.number().int().min(1).max(10_000),
    reason: z.string().trim().min(5).max(1000),
  })).mutation(async ({ input, ctx }) => {
    return ctx.db.transaction(async tx => {
      const [itemRef] = await tx.select({ saleId: productSaleItems.saleId })
        .from(productSaleItems).where(eq(productSaleItems.id, input.itemId)).limit(1);
      if (!itemRef) throw new TRPCError({ code: "NOT_FOUND" });
      const [sale] = await tx.select().from(productSales).where(and(
        eq(productSales.id, itemRef.saleId), eq(productSales.unitId, ctx.user.unitId)
      )).limit(1).for("update");
      if (!sale) throw new TRPCError({ code: "NOT_FOUND" });
      if (sale.canceledAt) throw new TRPCError({ code: "CONFLICT", message: "Não é possível alterar uma venda cancelada." });
      if (!sale.closureId)
        throw new TRPCError({ code: "CONFLICT", message: "Esta venda ainda não está vinculada a um fechamento." });
      const [closure] = await tx.select().from(closures).where(and(
        eq(closures.id, sale.closureId), eq(closures.unitId, ctx.user.unitId)
      )).limit(1).for("update");
      if (!closure || closure.deletedAt || closure.status !== "aguardando_conferencia")
        throw new TRPCError({ code: "CONFLICT", message: "A quantidade só pode ser corrigida enquanto o fechamento aguarda conferência." });
      const [item] = await tx.select().from(productSaleItems).where(and(
        eq(productSaleItems.id, input.itemId), eq(productSaleItems.saleId, sale.id)
      )).limit(1).for("update");
      if (!item) throw new TRPCError({ code: "NOT_FOUND" });
      if (item.quantity === input.quantity)
        return { success: true, changed: false, closureId: closure.id };

      let line;
      try {
        line = calculateSaleLine({
          priceCents: item.unitPriceCents,
          commissionMode: item.commissionMode,
          commissionValue: item.commissionValue,
        }, input.quantity, true);
      } catch (error) {
        if (error instanceof RangeError)
          throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
        throw error;
      }

      if (item.stockDebited) {
        const [product] = await tx.select().from(products).where(and(
          eq(products.id, item.productId), eq(products.unitId, ctx.user.unitId)
        )).limit(1).for("update");
        if (!product || product.stockQuantity === null)
          throw new TRPCError({ code: "CONFLICT", message: "O estoque deste produto não está disponível para reconciliar a correção." });
        let stockQuantity: number;
        try {
          stockQuantity = adjustTrackedStock(product.stockQuantity, item.quantity - input.quantity)!;
        } catch (error) {
          if (error instanceof RangeError)
            throw new TRPCError({ code: "BAD_REQUEST", message: error.message.includes("insuficiente")
              ? `Estoque insuficiente de ${product.name}. Disponível: ${product.stockQuantity}.`
              : error.message });
          throw error;
        }
        await tx.update(products).set({ stockQuantity, updatedAt: new Date() }).where(eq(products.id, product.id));
        await tx.insert(productStockMovements).values({
          unitId: ctx.user.unitId,
          productId: product.id,
          movementType: "sale_correction",
          quantityDelta: stockQuantity - product.stockQuantity,
          stockBefore: product.stockQuantity,
          stockAfter: stockQuantity,
          movementDate: sale.closureDate,
          reference: `Venda #${sale.id}, item #${item.id}`,
          notes: input.reason,
          saleId: sale.id,
          createdBy: ctx.user.id,
          idempotencyKey: `sale-correction:${item.id}:${crypto.randomUUID()}`,
        });
        await tx.insert(auditEvents).values({
          unitId: ctx.user.unitId,
          userId: ctx.user.id,
          targetType: "product",
          targetId: product.id,
          action: "product_stock_sale_corrected",
          field: "stockQuantity",
          beforeValue: String(product.stockQuantity),
          afterValue: String(stockQuantity),
          reason: `Correção da quantidade do item #${item.id}: ${input.reason}`,
        });
      }

      await tx.update(productSaleItems).set({
        quantity: input.quantity,
        totalCents: line.totalCents,
        commissionCents: line.commissionCents,
      }).where(eq(productSaleItems.id, item.id));
      const saleItems = await tx.select({
        totalCents: productSaleItems.totalCents,
        commissionCents: productSaleItems.commissionCents,
      }).from(productSaleItems).where(eq(productSaleItems.saleId, sale.id));
      const saleTotalCents = checkedTotal(
        saleItems.reduce((sum, row) => sum + row.totalCents, 0),
        "O total da venda excede o limite permitido."
      );
      const saleCommissionCents = checkedTotal(
        saleItems.reduce((sum, row) => sum + row.commissionCents, 0),
        "A comissão excede o limite permitido."
      );
      await tx.update(productSales).set({
        totalCents: saleTotalCents,
        commissionCents: saleCommissionCents,
      }).where(eq(productSales.id, sale.id));

      const closureSales = await tx.select({ totalCents: productSales.totalCents })
        .from(productSales).where(and(
          eq(productSales.closureId, closure.id), isNull(productSales.canceledAt)
        ));
      const productSalesCents = checkedTotal(
        closureSales.reduce((sum, row) => sum + row.totalCents, 0),
        "O total de produtos do fechamento excede o limite permitido."
      );
      const differenceCents = checkedDifference(
        calculateClosureDifferenceCents({
          receivedCents: closure.receivedCents,
          notesReceiptsCents: closure.notesReceiptsCents,
          salesCents: closure.salesCents,
          productSalesCents,
        }),
        "A diferença do fechamento excede o limite permitido."
      );
      const now = new Date();
      await tx.update(closures).set({
        productSalesCents,
        differenceCents,
        result: classify(differenceCents, closure.toleranceCents),
        revision: closure.revision + 1,
        updatedAt: now,
      }).where(eq(closures.id, closure.id));
      await tx.insert(auditEvents).values({
        unitId: ctx.user.unitId,
        userId: ctx.user.id,
        targetType: "productSaleItem",
        targetId: item.id,
        action: "product_sale_quantity_adjusted",
        field: "quantity",
        beforeValue: String(item.quantity),
        afterValue: String(input.quantity),
        reason: input.reason,
      });
      return { success: true, changed: true, closureId: closure.id, productSalesCents };
    });
  }),

  cancel: managerProcedure.input(z.object({ id: positiveId, reason: z.string().trim().min(5).max(1000) }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db.transaction(async tx => {
        const [sale] = await tx.select().from(productSales).where(and(
          eq(productSales.id, input.id), eq(productSales.unitId, ctx.user.unitId)
        )).limit(1).for("update");
        if (!sale) throw new TRPCError({ code: "NOT_FOUND" });
        if (sale.canceledAt) throw new TRPCError({ code: "CONFLICT", message: "Esta venda já foi cancelada." });
        const [closure] = sale.closureId ? await tx.select().from(closures).where(and(
          eq(closures.id, sale.closureId), eq(closures.unitId, ctx.user.unitId)
        )).limit(1).for("update") : [];
        const saleItems = await tx.select().from(productSaleItems)
          .where(eq(productSaleItems.saleId, sale.id));
        for (const item of saleItems) {
          if (!item.stockDebited) continue;
          const [product] = await tx.select().from(products).where(and(
            eq(products.id, item.productId), eq(products.unitId, ctx.user.unitId)
          )).limit(1).for("update");
          if (!product || product.stockQuantity === null)
            throw new TRPCError({ code: "CONFLICT", message: "O estoque deste produto não está disponível para concluir o cancelamento." });
          let stockQuantity: number;
          try {
            stockQuantity = adjustTrackedStock(product.stockQuantity, item.quantity)!;
          } catch (error) {
            if (error instanceof RangeError)
              throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
            throw error;
          }
          await tx.update(products).set({ stockQuantity, updatedAt: new Date() }).where(eq(products.id, product.id));
          await tx.insert(productStockMovements).values({
            unitId: ctx.user.unitId,
            productId: product.id,
            movementType: "sale_reversal",
            quantityDelta: item.quantity,
            stockBefore: product.stockQuantity,
            stockAfter: stockQuantity,
            movementDate: sale.closureDate,
            reference: `Estorno da venda #${sale.id}`,
            notes: input.reason,
            saleId: sale.id,
            createdBy: ctx.user.id,
            idempotencyKey: `sale-reversal:${sale.id}:item:${item.id}`,
          });
          await tx.insert(auditEvents).values({
            unitId: ctx.user.unitId,
            userId: ctx.user.id,
            targetType: "product",
            targetId: product.id,
            action: "product_stock_sale_canceled",
            field: "stockQuantity",
            beforeValue: String(product.stockQuantity),
            afterValue: String(stockQuantity),
            reason: `Estorno da venda #${sale.id}: ${input.reason}`,
          });
        }
        const now = new Date();
        await tx.update(productSales).set({ canceledAt: now, canceledBy: ctx.user.id, cancelReason: input.reason }).where(eq(productSales.id, sale.id));
        if (closure) {
          const otherSales = await tx.select({ totalCents: productSales.totalCents }).from(productSales).where(and(
            eq(productSales.closureId, closure.id), isNull(productSales.canceledAt)
          ));
          const productSalesCents = checkedTotal(
            otherSales.reduce((sum, row) => sum + row.totalCents, 0),
            "O total de produtos do fechamento excede o limite permitido."
          );
          const differenceCents = checkedDifference(
            calculateClosureDifferenceCents({
              receivedCents: closure.receivedCents,
              notesReceiptsCents: closure.notesReceiptsCents,
              salesCents: closure.salesCents,
              productSalesCents,
            }),
            "A diferença do fechamento excede o limite permitido."
          );
          await tx.update(closures).set({
            productSalesCents,
            differenceCents,
            result: classify(differenceCents, closure.toleranceCents),
            revision: closure.revision + 1,
            updatedAt: now,
          }).where(eq(closures.id, closure.id));
        }
        await tx.insert(auditEvents).values({
          unitId: ctx.user.unitId,
          userId: ctx.user.id,
          targetType: "productSale",
          targetId: sale.id,
          action: "product_sale_canceled",
          field: "canceledAt",
          beforeValue: null,
          afterValue: now.toISOString(),
          reason: input.reason,
        });
      });
      return { success: true };
    }),

  report: managerProcedure.input(z.object({ from: dateSchema.optional(), to: dateSchema.optional() }).optional())
    .query(async ({ input, ctx }) => {
      if (input?.from && input.to && input.from > input.to)
        throw new TRPCError({ code: "BAD_REQUEST", message: "A data inicial não pode ser posterior à final." });
      const conditions = [eq(productSales.unitId, ctx.user.unitId), isNull(productSales.canceledAt)];
      if (input?.from) conditions.push(gte(productSales.closureDate, input.from));
      if (input?.to) conditions.push(lte(productSales.closureDate, input.to));
      const rows = await ctx.db.select({
        sale: productSales,
        employeeName: employees.fullName,
        item: productSaleItems,
      }).from(productSales)
        .innerJoin(employees, eq(productSales.employeeId, employees.id))
        .innerJoin(productSaleItems, eq(productSaleItems.saleId, productSales.id))
        .where(and(...conditions))
        .orderBy(desc(productSales.closureDate), desc(productSales.id), asc(productSaleItems.id));
      const bySeller = new Map<number, { employeeId: number; sellerName: string; salesCents: number; commissionCents: number; quantity: number; count: number }>();
      for (const row of rows) {
        const summary = bySeller.get(row.sale.employeeId) ?? {
          employeeId: row.sale.employeeId,
          sellerName: row.sale.sellerName || row.employeeName,
          salesCents: 0,
          commissionCents: 0,
          quantity: 0,
          count: 0,
        };
        summary.salesCents += row.item.totalCents;
        summary.commissionCents += row.item.commissionCents;
        summary.quantity += row.item.quantity;
        summary.count += 1;
        bySeller.set(row.sale.employeeId, summary);
      }
      return {
        sellers: [...bySeller.values()].sort((a, b) => a.sellerName.localeCompare(b.sellerName, "pt-BR")),
        sales: rows.map(row => ({
          id: row.sale.id,
          date: row.sale.closureDate,
          shift: row.sale.shift,
          sellerName: row.sale.sellerName,
          totalCents: row.sale.totalCents,
          commissionCents: row.item.commissionCents,
          item: row.item,
        })),
      };
    }),
});
