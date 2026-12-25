CREATE TABLE "productSalesGoals" (
	"id" serial PRIMARY KEY NOT NULL,
	"unitId" integer NOT NULL,
	"employeeId" integer NOT NULL,
	"month" varchar(7) NOT NULL,
	"targetCents" integer NOT NULL,
	"createdBy" integer NOT NULL,
	"updatedBy" integer NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_sales_goal_month_check" CHECK ("productSalesGoals"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "product_sales_goal_target_check" CHECK ("productSalesGoals"."targetCents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "productSalesGoals" ADD CONSTRAINT "productSalesGoals_unitId_units_id_fk" FOREIGN KEY ("unitId") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "productSalesGoals" ADD CONSTRAINT "productSalesGoals_employeeId_employees_id_fk" FOREIGN KEY ("employeeId") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "productSalesGoals" ADD CONSTRAINT "productSalesGoals_createdBy_appUsers_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."appUsers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "productSalesGoals" ADD CONSTRAINT "productSalesGoals_updatedBy_appUsers_id_fk" FOREIGN KEY ("updatedBy") REFERENCES "public"."appUsers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_sales_goal_unit_employee_month_unique" ON "productSalesGoals" USING btree ("unitId","employeeId","month");--> statement-breakpoint
CREATE INDEX "product_sales_goal_employee_month_idx" ON "productSalesGoals" USING btree ("employeeId","month");