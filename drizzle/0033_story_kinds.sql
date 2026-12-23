-- The kinds of journal story are now a list the owner edits, so a story's kind is read as it is
-- stored. A story stored under one of the kinds the shop started with is moved to the nearest of
-- those it has now, as it was already shown: Fittings to Fit, Making to Fabric and Travel to Care.
-- Drafts and the versions kept for Restore are included.
UPDATE "journal_stories" SET
  "published" = CASE WHEN "published"->>'category' IN ('Fittings', 'Making', 'Travel') THEN jsonb_set("published", '{category}', '{"Fittings": "Fit", "Making": "Fabric", "Travel": "Care"}'::jsonb->("published"->>'category')) ELSE "published" END,
  "draft" = CASE WHEN "draft"->>'category' IN ('Fittings', 'Making', 'Travel') THEN jsonb_set("draft", '{category}', '{"Fittings": "Fit", "Making": "Fabric", "Travel": "Care"}'::jsonb->("draft"->>'category')) ELSE "draft" END
WHERE "published"->>'category' IN ('Fittings', 'Making', 'Travel') OR "draft"->>'category' IN ('Fittings', 'Making', 'Travel');--> statement-breakpoint
UPDATE "content_revisions" SET
  "snapshot" = jsonb_set("snapshot", '{category}', '{"Fittings": "Fit", "Making": "Fabric", "Travel": "Care"}'::jsonb->("snapshot"->>'category'))
WHERE "kind" = 'story' AND "snapshot"->>'category' IN ('Fittings', 'Making', 'Travel');
