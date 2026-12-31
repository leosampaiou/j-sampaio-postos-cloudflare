ALTER TABLE "salaryReceipts" ADD COLUMN "baseAmountCents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "salaryReceipts" ADD COLUMN "commissionCents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "salaryReceipts" ADD COLUMN "deductionsCents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "salaryReceipts" ADD COLUMN "deductionsDescription" varchar(500);--> statement-breakpoint
UPDATE "salaryReceipts" SET "baseAmountCents" = "amountCents";--> statement-breakpoint
ALTER TABLE "salaryReceipts" ADD CONSTRAINT "salary_receipt_breakdown_nonnegative" CHECK ("salaryReceipts"."baseAmountCents" >= 0 AND "salaryReceipts"."commissionCents" >= 0 AND "salaryReceipts"."deductionsCents" >= 0);
