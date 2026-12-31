ALTER TABLE "stockMovements" ADD COLUMN "invoiceAccessKey" varchar(44);--> statement-breakpoint
CREATE INDEX "stock_movement_invoice_key_idx" ON "stockMovements" USING btree ("unitId","tankId","invoiceAccessKey") WHERE "invoiceAccessKey" IS NOT NULL;
