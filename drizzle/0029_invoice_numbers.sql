-- Orders whose GST invoice was issued before invoices had a series of their own (it was issued at
-- dispatch, numbered from the order and dated the day it was placed) keep that number and date, and
-- each financial year's counter goes on from the highest number used in it.
WITH "legacy" AS (
  SELECT "id", split_part("number", '-', 1) AS "prefix", split_part("number", '-', 2) AS "place", coalesce("placed_at", "created_at") AS "at",
    extract(year FROM ((coalesce("placed_at", "created_at") AT TIME ZONE 'Asia/Kolkata') - interval '3 months'))::int AS "starts"
  FROM "orders"
  WHERE "status" IN ('shipped', 'out_for_delivery', 'delivered') AND "invoice_number" IS NULL
)
UPDATE "orders" SET
  "invoice_number" = "legacy"."prefix" || '/' || "legacy"."starts" || '-' || lpad((("legacy"."starts" + 1) % 100)::text, 2, '0') || '/' || "legacy"."place",
  "invoiced_at" = "legacy"."at"
FROM "legacy" WHERE "legacy"."id" = "orders"."id";--> statement-breakpoint
INSERT INTO "document_counters" ("kind", "year", "last")
SELECT 'invoice', split_part("invoice_number", '/', 2), max(split_part("invoice_number", '/', 3)::int)
FROM "orders" WHERE "invoice_number" ~ '^[A-Z0-9]+/[0-9]{4}-[0-9]{2}/[0-9]+$'
GROUP BY split_part("invoice_number", '/', 2)
ON CONFLICT ("kind", "year") DO UPDATE SET "last" = greatest("document_counters"."last", excluded."last");
