-- For a shop loaded before it had a T-shirts section (STITCHFORD.md §4.6): the category and its
-- fabric, hidden until the owner shows T-shirts in Catalogue, Categories. The sample T-shirts are not
-- added: the owner adds their own. A new database is loaded with all of it, so nothing is added to an
-- empty one; and a category or fabric already there stays as it is.
INSERT INTO "categories" ("side", "slug", "name", "description", "sort", "hidden")
SELECT 'men', 't-shirts', 'T-shirts', 'Crew-neck T-shirts in soft, breathable cotton jersey, for every day.', max("sort") + 1, true
FROM "categories"
HAVING count(*) > 0 AND NOT bool_or("slug" = 't-shirts');--> statement-breakpoint
INSERT INTO "fabrics" ("slug", "name", "origin", "weight", "used_for", "description", "swatch_image", "sort")
SELECT 'cotton-jersey', 'Cotton jersey', 'Tiruppur, Tamil Nadu', '180 to 240 g per square metre', 'T-shirts', 'A soft, breathable cotton that is knitted rather than woven, so it stretches comfortably as you move. It feels smooth against the skin and becomes softer with washing. Machine wash inside out at 30 °C with similar colours, and dry in shade.', '/images/fabrics/cotton-jersey.jpg', max("sort") + 1
FROM "fabrics"
HAVING count(*) > 0 AND NOT bool_or("slug" = 'cotton-jersey');--> statement-breakpoint
-- The wordmark is drawn (src/theme/logo.ts) while it is spelt as it is drawn, in small letters. The
-- change of the shop's name wrote it with a capital, which is set as plain text.
UPDATE "site_documents"
SET "published" = jsonb_set("published", '{wordmark}', '"stitchford"')
WHERE "key" = 'settings.store' AND "published" ->> 'wordmark' = 'Stitchford';--> statement-breakpoint
UPDATE "site_documents"
SET "draft" = jsonb_set("draft", '{wordmark}', '"stitchford"')
WHERE "key" = 'settings.store' AND "draft" ->> 'wordmark' = 'Stitchford';
