ALTER TABLE "shipments" ALTER COLUMN "awb" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_instructions" text;