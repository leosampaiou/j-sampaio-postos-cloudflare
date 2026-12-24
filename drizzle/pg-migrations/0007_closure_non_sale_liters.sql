ALTER TABLE "closureNozzles" ADD COLUMN "nonSaleLiters" numeric(14, 3) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "closureNozzles" ADD COLUMN "nonSaleReason" text;