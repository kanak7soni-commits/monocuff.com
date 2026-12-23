ALTER TABLE "categories" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "updated_by" uuid;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "swatch_width" integer;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "swatch_height" integer;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "swatch_alt" text;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "one_side" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "updated_by" uuid;--> statement-breakpoint
CREATE INDEX "newsletter_subscribers_consent_idx" ON "newsletter_subscribers" USING btree ("consent_at");--> statement-breakpoint
-- The starting content's "Wording for one side" for Irish linen (spec SIDES.md §9): stored for the day a linen piece arrives with Men only.
UPDATE "fabrics" SET "one_side" = '{"usedFor":{"men":"Shirts"}}'::jsonb WHERE "slug" = 'irish-linen' AND "one_side" = '{}'::jsonb;
