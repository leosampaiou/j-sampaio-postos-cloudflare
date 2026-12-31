import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { isValidCalendarDate } from "../../shared/businessDate";
import { isValidCpf } from "../../shared/cpf";
import {
  calculateSalaryReceiptAmounts,
  MAX_SALARY_RECEIPT_AMOUNT_CENTS,
} from "../../shared/salaryReceipt";
import {
  auditEvents,
  employees,
  salaryReceipts,
  units,
} from "../../drizzle/schema.pg";
import { managerProcedure, router } from "../_core/trpc";

const positiveId = z.number().int().positive();
const paymentDateSchema = z
  .string()
  .refine(isValidCalendarDate, "Informe uma data válida.");
const fileKeySchema = z
  .string()
  .min(1)
  .max(420)
  .regex(/^salary-receipts\/\d+\/\d+\/[0-9a-f-]{36}\.pdf$/i);

export const salaryReceiptsRouter = router({
  create: managerProcedure
    .input(
      z.object({
        employeeId: positiveId,
        baseAmountCents: z
          .number()
          .int()
          .positive()
          .max(MAX_SALARY_RECEIPT_AMOUNT_CENTS)
          .optional(),
        commissionCents: z
          .number()
          .int()
          .min(0)
          .max(MAX_SALARY_RECEIPT_AMOUNT_CENTS)
          .default(0),
        deductionsCents: z
          .number()
          .int()
          .min(0)
          .max(MAX_SALARY_RECEIPT_AMOUNT_CENTS)
          .default(0),
        deductionsDescription: z.string().trim().max(500).optional(),
        // Compatibilidade com a versão anterior do formulário.
        amountCents: z
          .number()
          .int()
          .positive()
          .max(MAX_SALARY_RECEIPT_AMOUNT_CENTS)
          .optional(),
        paymentDate: paymentDateSchema,
      })
    )
    .mutation(async ({ input, ctx }) => {
      const baseAmountCents = input.baseAmountCents ?? input.amountCents;
      if (baseAmountCents === undefined)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Informe o salário-base do recibo.",
        });
      if (input.deductionsCents > 0 && !input.deductionsDescription)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Descreva o motivo dos descontos ou ajustes.",
        });
      let amounts;
      try {
        amounts = calculateSalaryReceiptAmounts(
          baseAmountCents,
          input.commissionCents,
          input.deductionsCents
        );
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Confira os valores do recibo.",
        });
      }
      const [employee] = await ctx.db
        .select()
        .from(employees)
        .where(
          and(
            eq(employees.id, input.employeeId),
            eq(employees.unitId, ctx.user.unitId)
          )
        )
        .limit(1);
      if (!employee)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Funcionário não encontrado.",
        });
      const employeeCpf = employee.cpf;
      const employeeAddress = employee.address;
      if (!employeeCpf || !isValidCpf(employeeCpf) || !employeeAddress)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Complete e confira o CPF e o endereço do funcionário antes de emitir o recibo.",
        });

      const [employer] = await ctx.db
        .select({
          legalName: units.legalName,
          tradeName: units.tradeName,
          cnpj: units.cnpj,
          address: units.address,
          city: units.city,
          state: units.state,
          postalCode: units.postalCode,
        })
        .from(units)
        .where(eq(units.id, ctx.user.unitId))
        .limit(1);
      if (!employer)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Unidade não encontrada.",
        });

      const created = await ctx.db.transaction(async tx => {
        const [receipt] = await tx
          .insert(salaryReceipts)
          .values({
            unitId: ctx.user.unitId,
            employeeId: employee.id,
            employeeNameSnapshot: employee.fullName,
            employeeCpfSnapshot: employeeCpf,
            employeeAddressSnapshot: employeeAddress,
            amountCents: amounts.amountCents,
            baseAmountCents: amounts.baseAmountCents,
            commissionCents: amounts.commissionCents,
            deductionsCents: amounts.deductionsCents,
            deductionsDescription: input.deductionsDescription || null,
            paymentDate: input.paymentDate,
            createdBy: ctx.user.id,
          })
          .returning();
        await tx.insert(auditEvents).values({
          unitId: ctx.user.unitId,
          userId: ctx.user.id,
          targetType: "salary_receipt",
          targetId: receipt.id,
          action: "created",
        });
        return receipt;
      });
      return {
        ...created,
        status: "preparando" as const,
        employer,
      };
    }),

  list: managerProcedure
    .input(z.object({ employeeId: positiveId }))
    .query(async ({ input, ctx }) => {
      const [employee] = await ctx.db
        .select({ id: employees.id })
        .from(employees)
        .where(
          and(
            eq(employees.id, input.employeeId),
            eq(employees.unitId, ctx.user.unitId)
          )
        )
        .limit(1);
      if (!employee)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Funcionário não encontrado.",
        });
      const rows = await ctx.db
        .select()
        .from(salaryReceipts)
        .where(
          and(
            eq(salaryReceipts.unitId, ctx.user.unitId),
            eq(salaryReceipts.employeeId, input.employeeId)
          )
        )
        .orderBy(
          desc(salaryReceipts.paymentDate),
          desc(salaryReceipts.createdAt)
        );
      const [employer] = await ctx.db
        .select({
          legalName: units.legalName,
          tradeName: units.tradeName,
          cnpj: units.cnpj,
          address: units.address,
          city: units.city,
          state: units.state,
          postalCode: units.postalCode,
        })
        .from(units)
        .where(eq(units.id, ctx.user.unitId))
        .limit(1);
      if (!employer)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Unidade não encontrada.",
        });
      return rows.map(row => ({
        ...row,
        employer,
        status: row.signedFileKey
          ? ("assinado" as const)
          : row.generatedFileKey
            ? ("aguardando_assinatura" as const)
            : ("preparando" as const),
      }));
    }),

  uploadTarget: managerProcedure
    .input(
      z.object({
        receiptId: positiveId,
        kind: z.enum(["generated", "signed"]),
        fileName: z.string().trim().min(1).max(180),
        contentType: z.literal("application/pdf"),
        sizeBytes: z.number().int().positive().max(10_485_760),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const [receipt] = await ctx.db
        .select()
        .from(salaryReceipts)
        .where(
          and(
            eq(salaryReceipts.id, input.receiptId),
            eq(salaryReceipts.unitId, ctx.user.unitId)
          )
        )
        .limit(1);
      if (!receipt)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Recibo não encontrado.",
        });
      if (input.kind === "generated" && receipt.generatedFileKey)
        throw new TRPCError({
          code: "CONFLICT",
          message: "O PDF original já está armazenado.",
        });
      if (input.kind === "signed" && !receipt.generatedFileKey)
        throw new TRPCError({
          code: "CONFLICT",
          message: "Armazene o PDF original antes de anexar o assinado.",
        });
      if (input.kind === "signed" && receipt.signedFileKey)
        throw new TRPCError({
          code: "CONFLICT",
          message: "Este recibo já possui uma cópia assinada.",
        });
      if (!ctx.env.R2)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "O armazenamento seguro de recibos não está disponível.",
        });
      const key = `salary-receipts/${ctx.user.unitId}/${receipt.id}/${crypto.randomUUID()}.pdf`;
      return {
        key,
        uploadUrl: `/api/files/${key}`,
        contentType: "application/pdf" as const,
      };
    }),

  attachFile: managerProcedure
    .input(
      z.object({
        receiptId: positiveId,
        kind: z.enum(["generated", "signed"]),
        key: fileKeySchema,
      })
    )
    .mutation(async ({ input, ctx }) =>
      ctx.db.transaction(async tx => {
        const [receipt] = await tx
          .select()
          .from(salaryReceipts)
          .where(
            and(
              eq(salaryReceipts.id, input.receiptId),
              eq(salaryReceipts.unitId, ctx.user.unitId)
            )
          )
          .limit(1)
          .for("update");
        if (!receipt)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Recibo não encontrado.",
          });
        const expectedPrefix = `salary-receipts/${ctx.user.unitId}/${receipt.id}/`;
        if (!input.key.startsWith(expectedPrefix))
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "O arquivo não pertence a este recibo.",
          });

        if (input.kind === "generated") {
          if (
            receipt.generatedFileKey &&
            receipt.generatedFileKey !== input.key
          )
            throw new TRPCError({
              code: "CONFLICT",
              message: "O PDF original não pode ser substituído.",
            });
          if (receipt.generatedFileKey === input.key)
            return {
              success: true,
              key: input.key,
              status: "aguardando_assinatura" as const,
            };
          await tx
            .update(salaryReceipts)
            .set({ generatedFileKey: input.key })
            .where(eq(salaryReceipts.id, receipt.id));
          await tx.insert(auditEvents).values({
            unitId: ctx.user.unitId,
            userId: ctx.user.id,
            targetType: "salary_receipt",
            targetId: receipt.id,
            action: "original_pdf_attached",
          });
          return {
            success: true,
            key: input.key,
            status: "aguardando_assinatura" as const,
          };
        }

        if (!receipt.generatedFileKey)
          throw new TRPCError({
            code: "CONFLICT",
            message: "Armazene o PDF original antes de anexar o assinado.",
          });
        if (receipt.signedFileKey && receipt.signedFileKey !== input.key)
          throw new TRPCError({
            code: "CONFLICT",
            message: "A cópia assinada não pode ser substituída.",
          });
        if (receipt.signedFileKey === input.key)
          return { success: true, key: input.key, status: "assinado" as const };
        await tx
          .update(salaryReceipts)
          .set({ signedFileKey: input.key, signedAt: new Date() })
          .where(eq(salaryReceipts.id, receipt.id));
        await tx.insert(auditEvents).values({
          unitId: ctx.user.unitId,
          userId: ctx.user.id,
          targetType: "salary_receipt",
          targetId: receipt.id,
          action: "signed_pdf_attached",
        });
        return { success: true, key: input.key, status: "assinado" as const };
      })
    ),
});
