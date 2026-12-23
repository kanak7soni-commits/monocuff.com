-- monocuff offers no fittings, alterations or repairs, has no atelier to visit and no careers page
-- (MONOCUFF.md §8). A database loaded with the earlier starting content keeps /services/fittings as
-- a fixed page, which the office can neither unpublish nor remove, /about/atelier and /about/careers,
-- the story "What happens at a fitting", and menus that link to them: the pages, the story, their
-- versions and those links go (an address of one now answers 404). The menus' services column goes
-- with them. The footer's Client services column is Customer care, and the newsletter's starting
-- name, which named the atelier, is replaced where it was never changed. Other words that mention
-- what is gone stay editable in the office.
DELETE FROM "content_revisions" WHERE "kind" = 'page' AND "ref" IN (SELECT "id"::text FROM "content_pages" WHERE "href" IN ('/services/fittings', '/about/atelier', '/about/careers') OR "href" LIKE '/services/%');--> statement-breakpoint
DELETE FROM "content_pages" WHERE "href" IN ('/services/fittings', '/about/atelier', '/about/careers') OR "href" LIKE '/services/%';--> statement-breakpoint
DELETE FROM "content_revisions" WHERE "kind" = 'story' AND "ref" IN (SELECT "id"::text FROM "journal_stories" WHERE "slug" = 'what-happens-at-a-fitting');--> statement-breakpoint
DELETE FROM "journal_stories" WHERE "slug" = 'what-happens-at-a-fitting';--> statement-breakpoint
UPDATE "site_documents"
SET "published" = jsonb_set(
  "published",
  '{menuLinks}',
  COALESCE(
    (
      SELECT jsonb_agg("link" ORDER BY "position")
      FROM jsonb_array_elements("published"->'menuLinks') WITH ORDINALITY AS l("link", "position")
      WHERE split_part(split_part(COALESCE("link"->>'href', ''), '#', 1), '?', 1) NOT IN ('/services', '/about/atelier', '/about/careers')
        AND split_part(split_part(COALESCE("link"->>'href', ''), '#', 1), '?', 1) NOT LIKE '/services/%'
    ),
    '[]'::jsonb
  )
)
WHERE "key" = 'settings.menus' AND jsonb_typeof("published"->'menuLinks') = 'array';--> statement-breakpoint
UPDATE "site_documents"
SET "published" = jsonb_set(
  "published",
  '{nav,men}',
  COALESCE(
    (
      SELECT jsonb_agg("link" ORDER BY "position")
      FROM jsonb_array_elements("published"->'nav'->'men') WITH ORDINALITY AS l("link", "position")
      WHERE split_part(split_part(COALESCE("link"->>'href', ''), '#', 1), '?', 1) NOT IN ('/services', '/about/atelier', '/about/careers')
        AND split_part(split_part(COALESCE("link"->>'href', ''), '#', 1), '?', 1) NOT LIKE '/services/%'
    ),
    '[]'::jsonb
  )
)
WHERE "key" = 'settings.menus' AND jsonb_typeof("published"->'nav'->'men') = 'array';--> statement-breakpoint
UPDATE "site_documents"
SET "published" = jsonb_set(
  "published",
  '{nav,women}',
  COALESCE(
    (
      SELECT jsonb_agg("link" ORDER BY "position")
      FROM jsonb_array_elements("published"->'nav'->'women') WITH ORDINALITY AS l("link", "position")
      WHERE split_part(split_part(COALESCE("link"->>'href', ''), '#', 1), '?', 1) NOT IN ('/services', '/about/atelier', '/about/careers')
        AND split_part(split_part(COALESCE("link"->>'href', ''), '#', 1), '?', 1) NOT LIKE '/services/%'
    ),
    '[]'::jsonb
  )
)
WHERE "key" = 'settings.menus' AND jsonb_typeof("published"->'nav'->'women') = 'array';--> statement-breakpoint
UPDATE "site_documents"
SET "published" = "published" - 'services'
WHERE "key" = 'settings.menus' AND jsonb_typeof("published") = 'object';--> statement-breakpoint
UPDATE "site_documents"
SET "published" = jsonb_set(
  "published",
  '{footer,columns}',
  COALESCE(
    (
      SELECT jsonb_agg("kept" ORDER BY "index")
      FROM (
        SELECT
          "index",
          CASE
            WHEN jsonb_typeof("column") <> 'object' THEN "column"
            ELSE
              (CASE
                WHEN jsonb_typeof("column"->'links') = 'array' THEN jsonb_set(
                  "column",
                  '{links}',
                  COALESCE(
                    (
                      SELECT jsonb_agg("link" ORDER BY "position")
                      FROM jsonb_array_elements("column"->'links') WITH ORDINALITY AS l("link", "position")
                      WHERE split_part(split_part(COALESCE("link"->>'href', ''), '#', 1), '?', 1) NOT IN ('/services', '/about/atelier', '/about/careers')
                        AND split_part(split_part(COALESCE("link"->>'href', ''), '#', 1), '?', 1) NOT LIKE '/services/%'
                    ),
                    '[]'::jsonb
                  )
                )
                ELSE "column"
              END)
              || (CASE WHEN "column"->>'title' = 'Client services' THEN '{"title": "Customer care"}'::jsonb ELSE '{}'::jsonb END)
          END AS "kept"
        FROM jsonb_array_elements("published"->'footer'->'columns') WITH ORDINALITY AS c("column", "index")
      ) AS "columns"
      -- A column left with no link goes, as the office's own removal does (menusWithoutLink).
      WHERE jsonb_typeof("kept"->'links') IS DISTINCT FROM 'array' OR jsonb_array_length("kept"->'links') > 0
    ),
    '[]'::jsonb
  )
)
WHERE "key" = 'settings.menus' AND jsonb_typeof("published"->'footer'->'columns') = 'array' AND jsonb_array_length("published"->'footer'->'columns') > 0;--> statement-breakpoint
UPDATE "site_documents"
SET "published" = jsonb_set(
  "published",
  '{footer,newsletter}',
  '{"title": "New shirts, once a month", "text": "One email when new shirts and colours arrive, and nothing in between."}'::jsonb
)
WHERE "key" = 'settings.menus'
  AND "published"->'footer'->'newsletter'->>'title' = 'Letters from the atelier'
  AND "published"->'footer'->'newsletter'->>'text' = 'A monthly letter about fabric, making and new arrivals.';
