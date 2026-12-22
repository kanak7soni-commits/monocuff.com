-- The whole home page is one document (home.men), edited, published and restored on one screen.
--
-- "Why choose us" and "Services" had a document of their own (home.bands). They are now `making` and
-- `services` of the home page. This carries across what is on the shop and any draft waiting in
-- either document, so nothing on the shop changes and no draft is lost. What the home page already
-- holds wins, so running it twice changes nothing. The home.bands row and its versions stay as they
-- are, no longer read. No version number changes: what the page says is the same as before. Whoever
-- edited the earlier document counts as an editor of the home page, so a deployment leaves these
-- words alone (src/server/site/follow.ts) as it did before.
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
  END,
  "updated_by" = coalesce(home."updated_by", bands."updated_by"),
  "published_by" = coalesce(home."published_by", bands."published_by")
FROM "site_documents" AS bands
WHERE home."key" = 'home.men'
  AND bands."key" = 'home.bands'
  AND NOT (home."published" ?& ARRAY['making', 'services']);--> statement-breakpoint
-- The first screen of an earlier version showed a shirt cuff, a drawing and then a photograph, whose
-- files are no longer in the shop. A home page the owner has since edited keeps its words and takes
-- the photograph shown now, with its description and caption.
UPDATE "site_documents"
SET "published" = "published" || jsonb_build_object(
  'hero', jsonb_build_object('src', '/images/editorial/man-in-a-dark-green-shirt.jpg', 'alt', 'A bearded man in a dark green shirt with white buttons and pale blue jeans, sitting on a black chair with one arm resting on its back, against a pale grey wall', 'position', '50% 50%'),
  'phoneHero', jsonb_build_object('src', '/images/editorial/man-in-a-dark-green-shirt.jpg', 'position', '50% 0%'),
  'heroTitle', 'A dark green shirt, worn untucked with jeans.'
)
WHERE "key" = 'home.men' AND "published" -> 'hero' ->> 'src' IN ('/images/drawings/shirt-cuff.svg', '/images/editorial/buttoning-a-shirt-cuff.jpg');--> statement-breakpoint
UPDATE "site_documents"
SET "draft" = "draft" || jsonb_build_object(
  'hero', jsonb_build_object('src', '/images/editorial/man-in-a-dark-green-shirt.jpg', 'alt', 'A bearded man in a dark green shirt with white buttons and pale blue jeans, sitting on a black chair with one arm resting on its back, against a pale grey wall', 'position', '50% 50%'),
  'phoneHero', jsonb_build_object('src', '/images/editorial/man-in-a-dark-green-shirt.jpg', 'position', '50% 0%'),
  'heroTitle', 'A dark green shirt, worn untucked with jeans.'
)
WHERE "key" = 'home.men' AND "draft" -> 'hero' ->> 'src' IN ('/images/drawings/shirt-cuff.svg', '/images/editorial/buttoning-a-shirt-cuff.jpg');--> statement-breakpoint
-- Where only the phone's picture is one of those two, phones show the main photograph.
UPDATE "site_documents"
SET "published" = jsonb_set("published", '{phoneHero}', ("published" -> 'hero') - 'alt')
WHERE "key" = 'home.men' AND "published" -> 'phoneHero' ->> 'src' IN ('/images/drawings/shirt-cuff.svg', '/images/editorial/buttoning-a-shirt-cuff.jpg');--> statement-breakpoint
UPDATE "site_documents"
SET "draft" = jsonb_set("draft", '{phoneHero}', ("draft" -> 'hero') - 'alt')
WHERE "key" = 'home.men' AND "draft" -> 'phoneHero' ->> 'src' IN ('/images/drawings/shirt-cuff.svg', '/images/editorial/buttoning-a-shirt-cuff.jpg');
