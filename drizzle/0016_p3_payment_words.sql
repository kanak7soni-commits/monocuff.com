-- The payment methods can each be turned off (Settings, Policies). Pages of a database loaded earlier
-- name them in fixed words: each starting sentence, point and question that was never changed is
-- replaced by its new version, which lists the methods offered through the fact {{paymentMethods}}
-- or shows only while its method is offered ("offered"). Drafts are included; words the owner
-- has changed are left as they are.
UPDATE "content_pages" SET
  "published" = replace("published"::text, '{"text": "{{cashOnDelivery}}.", "type": "p"}', '{"text": "{{cashOnDelivery}}.", "type": "p", "offered": "cod"}')::jsonb,
  "draft" = replace("draft"::text, '{"text": "{{cashOnDelivery}}.", "type": "p"}', '{"text": "{{cashOnDelivery}}.", "type": "p", "offered": "cod"}')::jsonb
WHERE "href" = '/help/delivery' AND (strpos("published"::text, '{"text": "{{cashOnDelivery}}.", "type": "p"}') > 0 OR strpos("draft"::text, '{"text": "{{cashOnDelivery}}.", "type": "p"}') > 0);--> statement-breakpoint
UPDATE "content_pages" SET
  "published" = replace("published"::text, '{"text": "For cash on delivery orders, please have the amount ready in cash when the courier arrives.", "type": "p"}', '{"text": "For cash on delivery orders, please have the amount ready in cash when the courier arrives.", "type": "p", "offered": "cod"}')::jsonb,
  "draft" = replace("draft"::text, '{"text": "For cash on delivery orders, please have the amount ready in cash when the courier arrives.", "type": "p"}', '{"text": "For cash on delivery orders, please have the amount ready in cash when the courier arrives.", "type": "p", "offered": "cod"}')::jsonb
WHERE "href" = '/help/delivery' AND (strpos("published"::text, '{"text": "For cash on delivery orders, please have the amount ready in cash when the courier arrives.", "type": "p"}') > 0 OR strpos("draft"::text, '{"text": "For cash on delivery orders, please have the amount ready in cash when the courier arrives.", "type": "p"}') > 0);--> statement-breakpoint
UPDATE "content_pages" SET
  "published" = replace("published"::text, '{"answer": "Yes. You can pay with Google Pay, PhonePe, Paytm or any other UPI app on orders up to {{upiMax}}. We also accept credit and debit cards (RuPay, Visa, Mastercard and American Express) and net banking.", "question": "Can I pay with UPI?"}', '{"answer": "Yes. You can pay with Google Pay, PhonePe, Paytm or any other UPI app on orders up to {{upiMax}}. At checkout, you can pay by {{paymentMethods}}.", "offered": "upi", "question": "Can I pay with UPI?"}')::jsonb,
  "draft" = replace("draft"::text, '{"answer": "Yes. You can pay with Google Pay, PhonePe, Paytm or any other UPI app on orders up to {{upiMax}}. We also accept credit and debit cards (RuPay, Visa, Mastercard and American Express) and net banking.", "question": "Can I pay with UPI?"}', '{"answer": "Yes. You can pay with Google Pay, PhonePe, Paytm or any other UPI app on orders up to {{upiMax}}. At checkout, you can pay by {{paymentMethods}}.", "offered": "upi", "question": "Can I pay with UPI?"}')::jsonb
WHERE "href" = '/help/faqs' AND (strpos("published"::text, '{"answer": "Yes. You can pay with Google Pay, PhonePe, Paytm or any other UPI app on orders up to {{upiMax}}. We also accept credit and debit cards (RuPay, Visa, Mastercard and American Express) and net banking.", "question": "Can I pay with UPI?"}') > 0 OR strpos("draft"::text, '{"answer": "Yes. You can pay with Google Pay, PhonePe, Paytm or any other UPI app on orders up to {{upiMax}}. We also accept credit and debit cards (RuPay, Visa, Mastercard and American Express) and net banking.", "question": "Can I pay with UPI?"}') > 0);--> statement-breakpoint
UPDATE "content_pages" SET
  "published" = replace("published"::text, '{"answer": "{{cashOnDelivery}}. You can also pay by UPI, card or net banking.", "question": "Do you offer cash on delivery?"}', '{"answer": "{{cashOnDelivery}}. At checkout, you can pay by {{paymentMethods}}.", "offered": "cod", "question": "Do you offer cash on delivery?"}')::jsonb,
  "draft" = replace("draft"::text, '{"answer": "{{cashOnDelivery}}. You can also pay by UPI, card or net banking.", "question": "Do you offer cash on delivery?"}', '{"answer": "{{cashOnDelivery}}. At checkout, you can pay by {{paymentMethods}}.", "offered": "cod", "question": "Do you offer cash on delivery?"}')::jsonb
WHERE "href" = '/help/faqs' AND (strpos("published"::text, '{"answer": "{{cashOnDelivery}}. You can also pay by UPI, card or net banking.", "question": "Do you offer cash on delivery?"}') > 0 OR strpos("draft"::text, '{"answer": "{{cashOnDelivery}}. You can also pay by UPI, card or net banking.", "question": "Do you offer cash on delivery?"}') > 0);--> statement-breakpoint
UPDATE "content_pages" SET
  "published" = replace("published"::text, '"UPI, on orders up to {{upiMax}}"', '{"text": "UPI, on orders up to {{upiMax}}", "offered": "upi"}')::jsonb,
  "draft" = replace("draft"::text, '"UPI, on orders up to {{upiMax}}"', '{"text": "UPI, on orders up to {{upiMax}}", "offered": "upi"}')::jsonb
WHERE "href" = '/legal/terms' AND (strpos("published"::text, '"UPI, on orders up to {{upiMax}}"') > 0 OR strpos("draft"::text, '"UPI, on orders up to {{upiMax}}"') > 0);--> statement-breakpoint
UPDATE "content_pages" SET
  "published" = replace("published"::text, '"Credit and debit cards: RuPay, Visa, Mastercard and American Express"', '{"text": "Credit and debit cards: RuPay, Visa, Mastercard and American Express", "offered": "card"}')::jsonb,
  "draft" = replace("draft"::text, '"Credit and debit cards: RuPay, Visa, Mastercard and American Express"', '{"text": "Credit and debit cards: RuPay, Visa, Mastercard and American Express", "offered": "card"}')::jsonb
WHERE "href" = '/legal/terms' AND (strpos("published"::text, '"Credit and debit cards: RuPay, Visa, Mastercard and American Express"') > 0 OR strpos("draft"::text, '"Credit and debit cards: RuPay, Visa, Mastercard and American Express"') > 0);--> statement-breakpoint
UPDATE "content_pages" SET
  "published" = replace("published"::text, '"Net banking with all major Indian banks"', '{"text": "Net banking with all major Indian banks", "offered": "netbanking"}')::jsonb,
  "draft" = replace("draft"::text, '"Net banking with all major Indian banks"', '{"text": "Net banking with all major Indian banks", "offered": "netbanking"}')::jsonb
WHERE "href" = '/legal/terms' AND (strpos("published"::text, '"Net banking with all major Indian banks"') > 0 OR strpos("draft"::text, '"Net banking with all major Indian banks"') > 0);--> statement-breakpoint
UPDATE "content_pages" SET
  "published" = replace("published"::text, '"{{cashOnDelivery}}"', '{"text": "{{cashOnDelivery}}", "offered": "cod"}')::jsonb,
  "draft" = replace("draft"::text, '"{{cashOnDelivery}}"', '{"text": "{{cashOnDelivery}}", "offered": "cod"}')::jsonb
WHERE "href" = '/legal/terms' AND (strpos("published"::text, '"{{cashOnDelivery}}"') > 0 OR strpos("draft"::text, '"{{cashOnDelivery}}"') > 0);--> statement-breakpoint
UPDATE "content_pages" SET
  "published" = replace("published"::text, ' {{cashOnDelivery}}. Any delivery charge and cash on delivery fee are shown separately at checkout, include GST and are taxed at the same rate as the goods.', ' Any delivery charge or payment fee is shown separately at checkout, includes GST and is taxed at the same rate as the goods.')::jsonb,
  "draft" = replace("draft"::text, ' {{cashOnDelivery}}. Any delivery charge and cash on delivery fee are shown separately at checkout, include GST and are taxed at the same rate as the goods.', ' Any delivery charge or payment fee is shown separately at checkout, includes GST and is taxed at the same rate as the goods.')::jsonb
WHERE "href" = '/legal/terms' AND (strpos("published"::text, ' {{cashOnDelivery}}. Any delivery charge and cash on delivery fee are shown separately at checkout, include GST and are taxed at the same rate as the goods.') > 0 OR strpos("draft"::text, ' {{cashOnDelivery}}. Any delivery charge and cash on delivery fee are shown separately at checkout, include GST and are taxed at the same rate as the goods.') > 0);--> statement-breakpoint
UPDATE "content_pages" SET
  "published" = replace("published"::text, 'Except for cash on delivery, an order is placed only once payment has been confirmed.', 'An order paid for online is placed only once payment has been confirmed.')::jsonb,
  "draft" = replace("draft"::text, 'Except for cash on delivery, an order is placed only once payment has been confirmed.', 'An order paid for online is placed only once payment has been confirmed.')::jsonb
WHERE "href" = '/legal/terms' AND (strpos("published"::text, 'Except for cash on delivery, an order is placed only once payment has been confirmed.') > 0 OR strpos("draft"::text, 'Except for cash on delivery, an order is placed only once payment has been confirmed.') > 0);--> statement-breakpoint
UPDATE "content_pages" SET
  "published" = replace("published"::text, 'You can pay by UPI, credit or debit card, net banking or cash on delivery.', 'You can pay by {{paymentMethods}}.')::jsonb,
  "draft" = replace("draft"::text, 'You can pay by UPI, credit or debit card, net banking or cash on delivery.', 'You can pay by {{paymentMethods}}.')::jsonb
WHERE "href" = '/about' AND (strpos("published"::text, 'You can pay by UPI, credit or debit card, net banking or cash on delivery.') > 0 OR strpos("draft"::text, 'You can pay by UPI, credit or debit card, net banking or cash on delivery.') > 0);
