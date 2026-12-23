CREATE TABLE "sent_forms" (
	"id" uuid PRIMARY KEY NOT NULL,
	"content" text NOT NULL,
	"answer" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "sent_forms_created_idx" ON "sent_forms" USING btree ("created_at");