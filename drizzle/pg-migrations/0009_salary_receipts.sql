CREATE TABLE "salaryReceipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"unitId" integer NOT NULL,
	"employeeId" integer NOT NULL,
	"employeeNameSnapshot" varchar(160) NOT NULL,
	"employeeCpfSnapshot" varchar(11) NOT NULL,
	"employeeAddressSnapshot" varchar(500) NOT NULL,
	"amountCents" integer NOT NULL,
	"paymentDate" date NOT NULL,
	"generatedFileKey" varchar(420),
	"signedFileKey" varchar(420),
	"createdBy" integer NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"signedAt" timestamp with time zone,
	CONSTRAINT "salary_receipt_amount_positive" CHECK ("salaryReceipts"."amountCents" > 0)
);
--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "cpf" varchar(11);--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "address" varchar(500);--> statement-breakpoint
ALTER TABLE "salaryReceipts" ADD CONSTRAINT "salaryReceipts_unitId_units_id_fk" FOREIGN KEY ("unitId") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salaryReceipts" ADD CONSTRAINT "salaryReceipts_employeeId_employees_id_fk" FOREIGN KEY ("employeeId") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salaryReceipts" ADD CONSTRAINT "salaryReceipts_createdBy_appUsers_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."appUsers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "salary_receipts_unit_employee_date_idx" ON "salaryReceipts" USING btree ("unitId","employeeId","paymentDate");--> statement-breakpoint
CREATE INDEX "salary_receipts_employee_date_idx" ON "salaryReceipts" USING btree ("employeeId","paymentDate");--> statement-breakpoint
CREATE UNIQUE INDEX "employees_unit_cpf_unique" ON "employees" USING btree ("unitId","cpf") WHERE "employees"."cpf" IS NOT NULL;