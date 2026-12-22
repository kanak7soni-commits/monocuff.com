-- Why choose us and Services into the home page.
--
-- They had a document of their own (home.bands). They are now `making` and `services` of the home
-- page (home.men), edited, published and restored with the rest of it. This carries across what is on
-- the shop and any draft waiting in either document, so nothing on the shop changes and no draft is
-- lost. Until it has run, the shop and the office read the published words from home.bands
-- (withEarlierBands in src/server/site/stored.ts).
--
-- What the home page already holds wins, so running it twice changes nothing. The home.bands row and
-- its versions stay as they are, no longer read. No version number changes: what each document says
-- is the same as before.
UPDATE "site_documents" AS home
SET
  "published" = jsonb_strip_nulls(jsonb_build_object('making', bands."published" -> 'making', 'services', bands."published" -> 'services')) || home."published",
  "draft" = CASE
    WHEN home."draft" IS NULL AND bands."draft" IS NULL THEN NULL
    ELSE jsonb_strip_nulls(
      jsonb_build_object(
        'making', coalesce(bands."draft", bands."published") -> 'making',
        'services', coalesce(bands."draft", bands."published") -> 'services'
      )
    ) || coalesce(home."draft", home."published")
  END
FROM "site_documents" AS bands
WHERE home."key" = 'home.men'
  AND bands."key" = 'home.bands'
  AND NOT (home."published" ?& ARRAY['making', 'services']);
