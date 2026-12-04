ALTER TABLE "productSaleItems" ADD COLUMN "stockDebited" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "stockQuantity" integer;