-- The prior price of a price reduction (Consumer Protection (E-Commerce) Rules 2020, rule 4(13), added
-- by the amendment of 2026, in force from 1 January 2027; STITCHFORD.md §5): a reduced price is shown
-- beside the lowest price the product was offered at in the 30 days before the reduction began, never
-- beside a figure typed by hand. product_prices records each price a product was offered at in the
-- shop, from when to when, with the "was" price shown beside it; products keeps the announced
-- reduction (prior_price, reduced_since), worked out when the price changes (src/lib/prior-price.ts),
-- so the catalogue's cached reads need no clock. compare_at_price stays the regular price (the MRP)
-- while a sale price is set.
CREATE TABLE "product_prices" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"price" integer NOT NULL,
	"prior_price" integer,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	CONSTRAINT "product_prices_period" CHECK ("product_prices"."ends_at" is null or "product_prices"."ends_at" >= "product_prices"."starts_at"),
	CONSTRAINT "product_prices_prior_above_price" CHECK ("product_prices"."prior_price" is null or "product_prices"."prior_price" > "product_prices"."price")
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "prior_price" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "reduced_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "product_prices" ADD CONSTRAINT "product_prices_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_prices_product_idx" ON "product_prices" USING btree ("product_id","starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "product_prices_one_open" ON "product_prices" USING btree ("product_id") WHERE "product_prices"."ends_at" is null;--> statement-breakpoint
-- A sale price at or above the regular price was never shown as one (the shop needed the regular
-- price to be higher): it is cleared, so the price charged never exceeds the MRP from here on.
UPDATE "products" SET "compare_at_price" = NULL WHERE "compare_at_price" <= "price";--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_sale_below_regular" CHECK ("products"."compare_at_price" is null or "products"."price" < "products"."compare_at_price");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_reduction" CHECK (("products"."prior_price" is null and "products"."reduced_since" is null) or ("products"."prior_price" > "products"."price" and "products"."reduced_since" is not null and "products"."compare_at_price" is not null));--> statement-breakpoint
-- The history starts with each product in the shop at its current price, from its creation: the
-- only price on record. With no earlier, higher price on record, no reduction is announced yet: a
-- product on sale shows its price without a "was" price until its price is next cut (or the seed is
-- loaded again, which records the starting catalogue's history). Drafts and archived products are
-- not offered, so they start their history when they are published.
INSERT INTO "product_prices" ("product_id", "price", "starts_at")
SELECT "id", "price", "created_at" FROM "products" WHERE "status" = 'active';
