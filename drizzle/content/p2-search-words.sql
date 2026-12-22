-- The home page's title and description in search results into Store details.
--
-- They were part of the home page's document (home.men: `title`, `description`), while the title words
-- and description in Store details reached no page. Search engines now read the store's. This carries
-- the home page's published words across, facts included, wherever Store details still holds the words
-- the shop started with; words the owner has written there stay. The keys left in home.men are no
-- longer read.
--
-- Running it twice changes nothing. Run it before the home page is saved again, which drops its keys.
UPDATE "site_documents" AS store
SET "published" = store."published"
  || CASE
    WHEN store."published" ->> 'description' = 'Shop men’s shirts in Oxford cotton, linen, poplin and denim. Free delivery on orders of ₹999 or more, free returns within 15 days and cash on delivery.'
      AND home."published" ? 'description'
      THEN jsonb_build_object('description', home."published" -> 'description')
    ELSE '{}'::jsonb
  END
  || CASE
    WHEN store."published" ->> 'titleLine' = 'men’s clothing'
      THEN jsonb_build_object('titleLine', CASE WHEN coalesce(home."published" ->> 'title', 'Men’s shirts') = 'Men’s shirts' THEN 'men’s shirts' ELSE home."published" ->> 'title' END)
    ELSE '{}'::jsonb
  END
FROM "site_documents" AS home
WHERE store."key" = 'settings.store'
  AND home."key" = 'home.men';
