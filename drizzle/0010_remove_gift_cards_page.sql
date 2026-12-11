-- Gift cards are not offered (MONOCUFF.md §5). A database loaded with the earlier starting content
-- keeps /gift-cards as a fixed page, which the office can neither unpublish nor remove, and menus
-- that link to it: the page, its versions and those links go. Words that mention gift cards stay
-- editable in the office.
DELETE FROM "content_revisions" WHERE "kind" = 'page' AND "ref" IN (SELECT "id"::text FROM "content_pages" WHERE "href" = '/gift-cards');--> statement-breakpoint
DELETE FROM "content_pages" WHERE "href" = '/gift-cards';--> statement-breakpoint
UPDATE "site_documents"
SET "published" = jsonb_set(
  "published",
  '{menuLinks}',
  COALESCE(
    (SELECT jsonb_agg("link" ORDER BY "position") FROM jsonb_array_elements("published"->'menuLinks') WITH ORDINALITY AS l("link", "position") WHERE "link"->>'href' IS DISTINCT FROM '/gift-cards'),
    '[]'::jsonb
  )
)
WHERE "key" = 'settings.menus' AND jsonb_typeof("published"->'menuLinks') = 'array';--> statement-breakpoint
UPDATE "site_documents"
SET "published" = jsonb_set(
  "published",
  '{footer,columns}',
  (
    SELECT jsonb_agg(
      CASE
        WHEN jsonb_typeof("column"->'links') = 'array' THEN jsonb_set(
          "column",
          '{links}',
          COALESCE(
            (SELECT jsonb_agg("link" ORDER BY "position") FROM jsonb_array_elements("column"->'links') WITH ORDINALITY AS l("link", "position") WHERE "link"->>'href' IS DISTINCT FROM '/gift-cards'),
            '[]'::jsonb
          )
        )
        ELSE "column"
      END
      ORDER BY "index"
    )
    FROM jsonb_array_elements("published"->'footer'->'columns') WITH ORDINALITY AS c("column", "index")
  )
)
WHERE "key" = 'settings.menus' AND jsonb_typeof("published"->'footer'->'columns') = 'array' AND jsonb_array_length("published"->'footer'->'columns') > 0;
