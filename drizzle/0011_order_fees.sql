-- The delivery and cash on delivery fees fixed on each order when it is placed (MONOCUFF.md §5),
-- with the GST inside each, taxed at the highest GST rate among the order's lines.
ALTER TABLE "orders" ADD COLUMN "cod_fee" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Orders placed before: the only charge was express delivery, taxed as a courier service at 18%.
ALTER TABLE "orders" ADD COLUMN "fee_gst_rate" integer DEFAULT 18 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_fee_tax" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "orders" SET "delivery_fee_tax" = "delivery_fee" - round("delivery_fee" * 100.0 / 118)::integer WHERE "delivery_fee" > 0;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "fee_gst_rate" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "delivery_fee_tax" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cod_fee_tax" integer DEFAULT 0 NOT NULL;
