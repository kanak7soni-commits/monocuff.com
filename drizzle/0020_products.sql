ALTER TYPE "public"."stock_reason" ADD VALUE 'given_out' BEFORE 'returned';--> statement-breakpoint
ALTER TABLE "shipments" ALTER COLUMN "awb" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "search_words" text;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "item_name" text;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "new_product" jsonb;--> statement-breakpoint
ALTER TABLE "order_lines" ADD COLUMN "no_returns" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_instructions" text;--> statement-breakpoint
ALTER TABLE "product_colours" ADD COLUMN "family" text;--> statement-breakpoint
ALTER TABLE "product_colours" ADD COLUMN "hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "position" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "search_words" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "preview_details" jsonb;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "size_hidden" boolean DEFAULT false NOT NULL;