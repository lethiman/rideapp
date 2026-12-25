ALTER TABLE "otp_challenges" ALTER COLUMN "phone" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "otp_challenges" ADD COLUMN "email" text;--> statement-breakpoint
CREATE INDEX "otp_challenges_email" ON "otp_challenges" USING btree ("email","created_at");--> statement-breakpoint
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_target" CHECK (num_nonnulls("otp_challenges"."phone", "otp_challenges"."email") = 1);