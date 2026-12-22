ALTER TABLE "discounts" ADD COLUMN "online_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "discounts" ADD COLUMN "collection_id" integer;--> statement-breakpoint
ALTER TABLE "discounts" ADD COLUMN "product_ids" integer[];--> statement-breakpoint
ALTER TABLE "discounts" ADD COLUMN "shown" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_discount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "discount_online_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "discounts" ADD CONSTRAINT "discounts_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discounts" ADD CONSTRAINT "discounts_shown_codes" CHECK ("discounts"."kind" = 'code' or not "discounts"."shown");--> statement-breakpoint
ALTER TABLE "discounts" ADD CONSTRAINT "discounts_covers_one_way" CHECK ((cardinality("discounts"."category_ids") > 0)::int + ("discounts"."collection_id" is not null)::int + ("discounts"."product_ids" is not null)::int <= 1);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_discount_not_negative" CHECK ("orders"."delivery_discount" >= 0);