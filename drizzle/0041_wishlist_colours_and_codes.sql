DROP INDEX "wishlist_user_product";--> statement-breakpoint
DROP INDEX "wishlist_session_product";--> statement-breakpoint
ALTER TABLE "otp_challenges" ADD COLUMN "session_id" text;--> statement-breakpoint
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- What was saved without a colour was shown in the product's first one, so it is saved in that.
UPDATE "wishlist_items" SET "colour_id" = (SELECT "c"."id" FROM "product_colours" AS "c" WHERE "c"."product_id" = "wishlist_items"."product_id" ORDER BY "c"."hidden", "c"."sort", "c"."id" LIMIT 1) WHERE "colour_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "wishlist_user_product_colour" ON "wishlist_items" USING btree ("user_id","product_id","colour_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wishlist_session_product_colour" ON "wishlist_items" USING btree ("session_id","product_id","colour_id");