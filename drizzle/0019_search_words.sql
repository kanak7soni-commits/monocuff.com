-- The home page's title and description in search results are set in Settings, Store details.
--
-- They were part of the home page's own document (home.men: `title`, `description`), while the title
-- words and the description in Store details reached no page. Wherever Store details still holds words
-- the shop was loaded with, it now takes the home page's: the owner's, if they wrote their own there,
-- and otherwise the words the shop starts with today. Words the owner has written in Store details
-- stay. Whoever wrote the words carried across counts as an editor of Store details, so a deployment
-- leaves them alone (src/server/site/follow.ts). The two keys left in home.men are no longer read.
-- Running it twice changes nothing.
WITH "own" AS (
  SELECT
    CASE
      WHEN "published" ->> 'description' NOT IN (
        'Shop men’s shirts in Oxford cotton, linen, poplin, denim and chambray, made in India in sizes S to 3XL. Free returns within {{returnDays}} days, with doorstep pickup.',
        'Men’s shirts and nothing else: Oxford, linen, poplin, denim and chambray, in sizes S to 3XL, made in India. Free returns within {{returnDays}} days.',
        'Shirts for men in Oxford cotton, cotton-linen, poplin and denim, made in India, in sizes S to 3XL.',
        ''
      ) THEN "published" ->> 'description'
    END AS "description",
    CASE WHEN "published" ->> 'title' NOT IN ('Men’s shirts', '') THEN "published" ->> 'title' END AS "title",
    "updated_by",
    "published_by"
  FROM "site_documents"
  WHERE "key" = 'home.men'
), "takes" AS (
  SELECT
    "published" ->> 'description' IN (
      'Shop men’s shirts in Oxford cotton, linen, poplin and denim. Free delivery on orders of ₹999 or more and free 15-day returns. Cash on delivery available.',
      'Shop men’s shirts in Oxford cotton, linen, poplin and denim. Free delivery on orders of ₹999 or more, free returns within 15 days and cash on delivery.',
      'Men’s shirts in Oxford cotton, linen, poplin and denim, from ₹699. Free delivery on orders of ₹999 or more, free returns within 15 days and cash on delivery.',
      'Men’s shirts in oxford, linen, poplin and denim, from ₹699. Free delivery on orders of ₹999 or more, easy 15-day returns and cash on delivery.'
    ) AS "description",
    "published" ->> 'titleLine' IN ('men’s clothing', 'men’s shirts') AS "title"
  FROM "site_documents"
  WHERE "key" = 'settings.store'
)
UPDATE "site_documents" AS "store"
SET
  "published" = "store"."published"
    || CASE
      WHEN "takes"."description" THEN jsonb_build_object('description', coalesce("own"."description", 'Shop men’s shirts in Oxford cotton, linen, poplin, denim and chambray, made in India in sizes S to 3XL. Free returns within {{returnDays}} days, with doorstep pickup.'))
      ELSE '{}'::jsonb
    END
    || CASE WHEN "takes"."title" THEN jsonb_build_object('titleLine', coalesce("own"."title", 'men’s shirts')) ELSE '{}'::jsonb END,
  "updated_by" = coalesce("store"."updated_by", CASE WHEN ("takes"."description" AND "own"."description" IS NOT NULL) OR ("takes"."title" AND "own"."title" IS NOT NULL) THEN "own"."updated_by" END),
  "published_by" = coalesce("store"."published_by", CASE WHEN ("takes"."description" AND "own"."description" IS NOT NULL) OR ("takes"."title" AND "own"."title" IS NOT NULL) THEN "own"."published_by" END)
FROM "own", "takes"
WHERE "store"."key" = 'settings.store' AND ("takes"."description" OR "takes"."title");
