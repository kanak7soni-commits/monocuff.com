ALTER TABLE "orders" ADD COLUMN "return_courier_cap" integer;--> statement-breakpoint
ALTER TABLE "returns" ADD COLUMN "collected_on" date;--> statement-breakpoint
-- The day each return already collected left the customer: the day staff marked it as picked up, in India.
UPDATE "returns" SET "collected_on" = ("marked"."at" AT TIME ZONE 'Asia/Kolkata')::date
FROM (SELECT "entity_id", max("created_at") AS "at" FROM "staff_actions" WHERE "entity" = 'return' AND "action" = 'return.picked_up' GROUP BY "entity_id") AS "marked"
WHERE "marked"."entity_id" = "returns"."number" AND "returns"."status" NOT IN ('requested', 'pickup_scheduled', 'cancelled');