-- The shop was called monocuff until 21 December 2026 and is Stitchford (stitchford.com) from then on
-- (STITCHFORD.md §1). A database loaded under the old name still says it in its settings, pages and
-- stories: the name, the domain (its email addresses), the stand-in UPI ID and the names of the cookies
-- and browser storage are rewritten wherever they stand in the site's words, drafts included. Addresses
-- on other sites (instagram.com/monocuff) are left alone, and so is history: earlier versions
-- (content_revisions), messages already sent, the office's log and the seller each order was placed with.
CREATE OR REPLACE FUNCTION pg_temp.stitchford("words" text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(
    regexp_replace(
      replace(replace("words", 'monocuff.com', 'stitchford.com'), 'monocuff@icici', 'stitchford@icici'),
      '\mmonocuff_(session|side|pin|staff)\M', 'stitchford_\1', 'g'
    ),
    '(?<![/@._-])\mmonocuff\M(?![@_])', 'Stitchford', 'gi'
  )
$$;--> statement-breakpoint
UPDATE "site_documents"
SET "published" = pg_temp.stitchford("published"::text)::jsonb, "draft" = pg_temp.stitchford("draft"::text)::jsonb
WHERE "published"::text ILIKE '%monocuff%' OR "draft"::text ILIKE '%monocuff%';--> statement-breakpoint
UPDATE "content_pages"
SET "published" = pg_temp.stitchford("published"::text)::jsonb, "draft" = pg_temp.stitchford("draft"::text)::jsonb
WHERE "published"::text ILIKE '%monocuff%' OR "draft"::text ILIKE '%monocuff%';--> statement-breakpoint
UPDATE "journal_stories"
SET "published" = pg_temp.stitchford("published"::text)::jsonb, "draft" = pg_temp.stitchford("draft"::text)::jsonb
WHERE "published"::text ILIKE '%monocuff%' OR "draft"::text ILIKE '%monocuff%';--> statement-breakpoint
-- The store's own pictures are credited to it, which is how the shop knows they are its own.
UPDATE "product_images" SET "credit" = 'Stitchford' WHERE lower(trim("credit")) = 'monocuff';--> statement-breakpoint
UPDATE "media" SET "credit" = 'Stitchford' WHERE lower(trim("credit")) = 'monocuff';--> statement-breakpoint
-- Order numbers read SF-0419 (they read MC-0419), and the shop looks an order up by that number only.
-- Safe once, before launch, while a database holds nothing but sample and trial orders; a real
-- order's number, and the invoice number made from it, must never change again.
UPDATE "staff_actions" SET "entity_id" = 'SF-' || substr("entity_id", 4) WHERE "entity" = 'order' AND "entity_id" ~ '^MC-[0-9]+$';--> statement-breakpoint
UPDATE "orders" SET "number" = 'SF-' || substr("number", 4) WHERE "number" ~ '^MC-[0-9]+$';
