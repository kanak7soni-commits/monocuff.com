-- The Cotton jersey page says where the fabric is made, not woven (fabrics.knitted, 0028).
UPDATE "fabrics" SET "knitted" = true WHERE "slug" = 'cotton-jersey';
