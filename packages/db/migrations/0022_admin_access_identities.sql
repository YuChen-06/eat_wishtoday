CREATE TABLE "admin_access_identities" (
	"email" text PRIMARY KEY NOT NULL,
	"school_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_access_identity_email_ck" CHECK ("admin_access_identities"."email"=lower(btrim("admin_access_identities"."email")) AND char_length("admin_access_identities"."email") BETWEEN 3 AND 320 AND "admin_access_identities"."email" ~ '^[^[:space:]@]+@[^[:space:]@]+$')
);
--> statement-breakpoint
ALTER TABLE "admin_access_identities" ADD CONSTRAINT "admin_access_identities_school_id_user_id_users_school_id_id_fk" FOREIGN KEY ("school_id","user_id") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_access_identities_user_idx" ON "admin_access_identities" USING btree ("user_id");