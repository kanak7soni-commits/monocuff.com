CREATE TYPE "public"."discount_kind" AS ENUM('code', 'offer');--> statement-breakpoint
CREATE TABLE "discounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" "discount_kind" NOT NULL,
	"code" text,
	"rule" jsonb NOT NULL,
	"goods" text NOT NULL,
	"minimum_goods" integer DEFAULT 0 NOT NULL,
	"first_order_only" boolean DEFAULT false NOT NULL,
	"total_limit" integer,
	"customer_limit" integer,
	"category_ids" integer[] DEFAULT '{}' NOT NULL,
	"includes_sale" boolean DEFAULT false NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discounts_code_unique" UNIQUE("code"),
	CONSTRAINT "discounts_code_or_offer" CHECK (("discounts"."kind" = 'code') = ("discounts"."code" is not null)),
	CONSTRAINT "discounts_code_written" CHECK ("discounts"."code" ~ '^[A-Z0-9]{3,20}$'),
	CONSTRAINT "discounts_ends_after_start" CHECK ("discounts"."starts_at" is null or "discounts"."ends_at" is null or "discounts"."ends_at" > "discounts"."starts_at"),
	CONSTRAINT "discounts_minimum_not_negative" CHECK ("discounts"."minimum_goods" >= 0),
	CONSTRAINT "discounts_limits_positive" CHECK (("discounts"."total_limit" is null or "discounts"."total_limit" > 0) and ("discounts"."customer_limit" is null or "discounts"."customer_limit" > 0)),
	CONSTRAINT "discounts_limits_on_codes" CHECK ("discounts"."kind" = 'code' or ("discounts"."total_limit" is null and "discounts"."customer_limit" is null and not "discounts"."first_order_only"))
);
--> statement-breakpoint
ALTER TABLE "carts" ADD COLUMN "discount_code" text;--> statement-breakpoint
ALTER TABLE "order_lines" ADD COLUMN "discount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "discount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "discount_id" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "discount_code" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "discount_label" text;--> statement-breakpoint
-- What was paid for the units sent back. No order had a discount before now: the price each time the number.
ALTER TABLE "return_lines" ADD COLUMN "paid" integer;--> statement-breakpoint
UPDATE "return_lines" SET "paid" = "order_lines"."unit_price" * "return_lines"."quantity" FROM "order_lines" WHERE "order_lines"."id" = "return_lines"."order_line_id";--> statement-breakpoint
ALTER TABLE "return_lines" ALTER COLUMN "paid" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_discount_id_discounts_id_fk" FOREIGN KEY ("discount_id") REFERENCES "public"."discounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_discount_idx" ON "orders" USING btree ("discount_id") WHERE "orders"."discount_id" is not null;--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_discount_within_line" CHECK ("order_lines"."discount" >= 0 and "order_lines"."discount" <= "order_lines"."unit_price" * "order_lines"."quantity");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_discount_within_goods" CHECK ("orders"."discount" >= 0 and "orders"."discount" <= "orders"."subtotal");