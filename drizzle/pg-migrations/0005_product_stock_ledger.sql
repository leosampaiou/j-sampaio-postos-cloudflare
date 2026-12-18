CREATE TYPE "public"."product_stock_movement_type" AS ENUM('opening_balance', 'entry', 'sale', 'sale_reversal', 'sale_correction', 'adjustment');--> statement-breakpoint
CREATE TABLE "productStockMovements" (
	"id" serial PRIMARY KEY NOT NULL,
	"unitId" integer NOT NULL,
	"productId" integer NOT NULL,
	"movementType" "product_stock_movement_type" NOT NULL,
	"quantityDelta" integer NOT NULL,
	"stockBefore" integer NOT NULL,
	"stockAfter" integer NOT NULL,
	"movementDate" date NOT NULL,
	"unitCostCents" integer,
	"supplier" varchar(200),
	"reference" varchar(200),
	"notes" text,
	"saleId" integer,
	"createdBy" integer NOT NULL,
	"idempotencyKey" varchar(180) NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_stock_movement_stock_nonnegative_check" CHECK ("productStockMovements"."stockBefore" >= 0 AND "productStockMovements"."stockAfter" >= 0),
	CONSTRAINT "product_stock_movement_delta_check" CHECK ("productStockMovements"."stockAfter" = "productStockMovements"."stockBefore" + "productStockMovements"."quantityDelta"),
	CONSTRAINT "product_stock_movement_cost_check" CHECK ("productStockMovements"."unitCostCents" IS NULL OR "productStockMovements"."unitCostCents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "productStockMovements" ADD CONSTRAINT "productStockMovements_unitId_units_id_fk" FOREIGN KEY ("unitId") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "productStockMovements" ADD CONSTRAINT "productStockMovements_productId_products_id_fk" FOREIGN KEY ("productId") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "productStockMovements" ADD CONSTRAINT "productStockMovements_saleId_productSales_id_fk" FOREIGN KEY ("saleId") REFERENCES "public"."productSales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "productStockMovements" ADD CONSTRAINT "productStockMovements_createdBy_appUsers_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."appUsers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_stock_movement_unit_idempotency_unique" ON "productStockMovements" USING btree ("unitId","idempotencyKey");--> statement-breakpoint
CREATE INDEX "product_stock_movement_unit_time_idx" ON "productStockMovements" USING btree ("unitId","createdAt");--> statement-breakpoint
CREATE INDEX "product_stock_movement_product_time_idx" ON "productStockMovements" USING btree ("productId","createdAt");--> statement-breakpoint
CREATE INDEX "product_stock_movement_sale_idx" ON "productStockMovements" USING btree ("saleId");--> statement-breakpoint
INSERT INTO "productStockMovements" (
	"unitId", "productId", "movementType", "quantityDelta", "stockBefore",
	"stockAfter", "movementDate", "createdBy", "idempotencyKey"
)
SELECT
	products."unitId", products."id", 'opening_balance', products."stockQuantity",
	0, products."stockQuantity", CURRENT_DATE, products."createdBy",
	'opening:' || products."id"::text
FROM "products"
WHERE products."stockQuantity" IS NOT NULL;
