-- A back-in-stock message names the product it offers in a column of its own (0036), so its words can be
-- the owner's. Those not sent yet were written with the shop's own words, in which the product's address
-- is the only one: they are given it from there.
UPDATE "outbox" SET "product_slug" = substring("body" from '/products/([a-z0-9-]+)')
WHERE "template" = 'back-in-stock' AND "sent_at" IS NULL AND "product_slug" IS NULL;
