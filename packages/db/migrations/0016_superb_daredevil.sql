ALTER TABLE "submissions" ADD COLUMN "idempotency_key" text NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "request_digest" text NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "submissions_owner_idempotency_uq" ON "submissions" USING btree ("school_id","submitter_id","idempotency_key");--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_digest_ck" CHECK ("submissions"."request_digest" ~ '^[0-9a-f]{64}$' AND length("submissions"."idempotency_key") BETWEEN 8 AND 128);