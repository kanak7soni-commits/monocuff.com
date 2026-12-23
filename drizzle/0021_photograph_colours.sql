-- The photographs of a product with one colour belong to that colour, as the office now stores them.
--
-- Products stored earlier kept them for every colour. Which products: those with one colour, and
-- those with several where no photograph names a colour (they were uploaded while there was one).
-- Their photographs go to the first colour. A product where the office has already given a photograph
-- to a colour keeps its "All colours" photographs, and technical drawings (role 'flat') stay for
-- every colour. Running it twice changes nothing.
WITH "first_colour" AS (
  SELECT DISTINCT ON ("product_id") "product_id", "id" AS "colour_id"
  FROM "product_colours"
  ORDER BY "product_id", "sort", "id"
)
UPDATE "product_images" AS "i"
SET "colour_id" = "f"."colour_id"
FROM "first_colour" AS "f"
WHERE "i"."product_id" = "f"."product_id"
  AND "i"."colour_id" IS NULL
  AND "i"."role" <> 'flat'
  AND NOT EXISTS (
    SELECT 1 FROM "product_images" AS "tied"
    WHERE "tied"."product_id" = "i"."product_id" AND "tied"."colour_id" IS NOT NULL AND "tied"."role" <> 'flat'
  );
