-- Whether customers can cancel an order online is now a choice of Settings, Policies. The FAQs and the
-- terms of sale say how to cancel through a fact that follows it: the starting sentence on each page is
-- replaced where it was never changed. Drafts are included; words the owner has changed are left as
-- they are, and running this again changes nothing.
UPDATE "content_pages" SET
  "published" = replace("published"::text, 'Please call or message us as soon as possible.', '{{howToCancel}}')::jsonb,
  "draft" = replace("draft"::text, 'Please call or message us as soon as possible.', '{{howToCancel}}')::jsonb
WHERE "href" = '/help/faqs' AND (strpos("published"::text, 'Please call or message us as soon as possible.') > 0 OR strpos("draft"::text, 'Please call or message us as soon as possible.') > 0);--> statement-breakpoint
UPDATE "content_pages" SET
  "published" = replace("published"::text, 'To cancel, please call or message customer care as soon as possible.', '{{howToCancel}}')::jsonb,
  "draft" = replace("draft"::text, 'To cancel, please call or message customer care as soon as possible.', '{{howToCancel}}')::jsonb
WHERE "href" = '/legal/terms' AND (strpos("published"::text, 'To cancel, please call or message customer care as soon as possible.') > 0 OR strpos("draft"::text, 'To cancel, please call or message customer care as soon as possible.') > 0);
