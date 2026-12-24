ALTER TABLE "return_lines" ADD COLUMN "new_size_quantity" integer;--> statement-breakpoint
-- What the returns so far have given for their exchanges: at the pickup, for every item booked; in a parcel of its own, for every item that came.
UPDATE "return_lines" SET "new_size_quantity" = CASE WHEN "returns"."exchange_at" = 'pickup' THEN "return_lines"."quantity" ELSE coalesce("return_lines"."received_quantity", "return_lines"."quantity") END
FROM "returns"
WHERE "returns"."id" = "return_lines"."return_id" AND "return_lines"."exchange_size" IS NOT NULL AND "return_lines"."accepted" IS DISTINCT FROM false
  AND CASE WHEN "returns"."exchange_at" = 'pickup' THEN "returns"."status" NOT IN ('requested', 'pickup_scheduled', 'cancelled') ELSE "returns"."exchange_sent_on" IS NOT NULL END;--> statement-breakpoint
-- An item exchanged at the pickup that was then not in the parcel was counted as worth nothing. It is worth what was paid for it, as the other units of its line are refunded beside it.
UPDATE "return_lines" SET "paid" = "return_lines"."paid" + (("order_lines"."unit_price"::bigint * "order_lines"."quantity" - "order_lines"."discount") * ("return_lines"."new_size_quantity" - "return_lines"."received_quantity") / "order_lines"."quantity")::integer
FROM "order_lines"
WHERE "order_lines"."id" = "return_lines"."order_line_id" AND "return_lines"."new_size_quantity" > "return_lines"."received_quantity";
