ALTER TABLE "categories" ADD COLUMN "search_words" text;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "item_name" text;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "new_product" jsonb;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "search_words" text;