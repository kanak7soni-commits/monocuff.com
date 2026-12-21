-- The "was" price beside a sale price is the lowest price the shirt was offered at in the 30 days
-- before the reduction (STITCHFORD.md §5; migration 0013 keeps the record it is worked out from). A
-- database loaded earlier still says in its terms that a sale price shows the MRP it is reduced from,
-- and its Sale page does not say what "was" means: both starting sentences are replaced wherever they
-- were never changed, drafts included. The legal pages all took the shop's new name with migration
-- 0014 and these words, so the ones still dated as they were loaded are dated 22 December 2026.
UPDATE "content_pages"
SET
  "published" = replace("published"::text, ', and it is the price you pay; a sale price shows the MRP it is reduced from.', ', and it is the price you pay unless the shirt has a sale price. The “was” price beside a sale price is the lowest price we offered the shirt at in the 30 days before the reduction; the MRP stays under Product details.')::jsonb,
  "draft" = replace("draft"::text, ', and it is the price you pay; a sale price shows the MRP it is reduced from.', ', and it is the price you pay unless the shirt has a sale price. The “was” price beside a sale price is the lowest price we offered the shirt at in the 30 days before the reduction; the MRP stays under Product details.')::jsonb
WHERE "href" = '/legal/terms' AND ("published"::text LIKE '%; a sale price shows the MRP it is reduced from.%' OR "draft"::text LIKE '%; a sale price shows the MRP it is reduced from.%');--> statement-breakpoint
UPDATE "content_pages"
SET "published" = jsonb_set("published", '{updated}', '"2026-12-22"')
WHERE "href" LIKE '/legal/%' AND "published"->>'updated' IN ('2026-12-17', '2026-12-18');--> statement-breakpoint
UPDATE "content_pages"
SET "draft" = jsonb_set("draft", '{updated}', '"2026-12-22"')
WHERE "href" LIKE '/legal/%' AND "draft"->>'updated' IN ('2026-12-17', '2026-12-18');--> statement-breakpoint
UPDATE "site_documents"
SET
  "published" = replace("published"::text, 'Shirts from this and earlier seasons at sale prices. A sale shirt', 'Shirts from this and earlier seasons at sale prices. The “was” price beside each is the lowest we offered it at in the 30 days before the reduction. A sale shirt')::jsonb,
  "draft" = replace("draft"::text, 'Shirts from this and earlier seasons at sale prices. A sale shirt', 'Shirts from this and earlier seasons at sale prices. The “was” price beside each is the lowest we offered it at in the 30 days before the reduction. A sale shirt')::jsonb
WHERE "key" = 'collections' AND ("published"::text LIKE '%Shirts from this and earlier seasons at sale prices. A sale shirt%' OR "draft"::text LIKE '%Shirts from this and earlier seasons at sale prices. A sale shirt%');
