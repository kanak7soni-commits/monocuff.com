ALTER TABLE "users" DROP CONSTRAINT "users_email_unique";--> statement-breakpoint
ALTER TABLE "otp_challenges" ALTER COLUMN "mobile" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "otp_challenges" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "otp_email_idx" ON "otp_challenges" USING btree ("email","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_verified_idx" ON "users" USING btree ("email") WHERE "users"."email_verified_at" is not null;--> statement-breakpoint
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_one_address" CHECK (num_nonnulls("otp_challenges"."mobile", "otp_challenges"."email") = 1);