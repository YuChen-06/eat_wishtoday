CREATE TABLE "announcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"campus_id" uuid,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"cta_label" text,
	"cta_path" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "announcements_text_ck" CHECK (length(btrim("announcements"."title")) BETWEEN 1 AND 100 AND length(btrim("announcements"."message")) BETWEEN 1 AND 500),
	CONSTRAINT "announcements_cta_ck" CHECK (("announcements"."cta_label" IS NULL AND "announcements"."cta_path" IS NULL) OR ("announcements"."cta_label" IS NOT NULL AND "announcements"."cta_path" IS NOT NULL)),
	CONSTRAINT "announcements_window_ck" CHECK ("announcements"."ends_at" IS NULL OR "announcements"."starts_at" IS NULL OR "announcements"."starts_at"<"announcements"."ends_at")
);
--> statement-breakpoint
CREATE TABLE "submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"submitter_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"stall_id" uuid,
	"offering_id" uuid,
	"message" text NOT NULL,
	"media_id" uuid,
	"resolution_reason" text,
	"resolved_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "submissions_kind_ck" CHECK ("submissions"."kind" IN ('stall_wayfinding','offering_correction','product_feedback')),
	CONSTRAINT "submissions_status_ck" CHECK ("submissions"."status" IN ('pending','accepted','rejected','withdrawn')),
	CONSTRAINT "submissions_target_ck" CHECK (("submissions"."kind"='stall_wayfinding' AND "submissions"."stall_id" IS NOT NULL AND "submissions"."offering_id" IS NULL) OR ("submissions"."kind"='offering_correction' AND "submissions"."stall_id" IS NULL AND "submissions"."offering_id" IS NOT NULL AND "submissions"."media_id" IS NULL) OR ("submissions"."kind"='product_feedback' AND "submissions"."stall_id" IS NULL AND "submissions"."offering_id" IS NULL AND "submissions"."media_id" IS NULL)),
	CONSTRAINT "submissions_message_ck" CHECK (length(btrim("submissions"."message")) BETWEEN 1 AND 2000),
	CONSTRAINT "submissions_resolution_ck" CHECK (("submissions"."status"='pending' AND "submissions"."resolved_at" IS NULL AND "submissions"."resolved_by" IS NULL) OR ("submissions"."status"<>'pending' AND "submissions"."status"<>'withdrawn' AND "submissions"."resolved_at" IS NOT NULL AND "submissions"."resolved_by" IS NOT NULL) OR ("submissions"."status"='withdrawn' AND "submissions"."resolved_at" IS NOT NULL AND "submissions"."resolved_by" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_school_id_campus_id_campuses_school_id_id_fk" FOREIGN KEY ("school_id","campus_id") REFERENCES "public"."campuses"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_school_id_created_by_users_school_id_id_fk" FOREIGN KEY ("school_id","created_by") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_school_id_updated_by_users_school_id_id_fk" FOREIGN KEY ("school_id","updated_by") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_school_id_submitter_id_users_school_id_id_fk" FOREIGN KEY ("school_id","submitter_id") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_school_id_stall_id_stalls_school_id_id_fk" FOREIGN KEY ("school_id","stall_id") REFERENCES "public"."stalls"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_school_id_offering_id_offerings_school_id_id_fk" FOREIGN KEY ("school_id","offering_id") REFERENCES "public"."offerings"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_school_id_media_id_media_school_id_id_fk" FOREIGN KEY ("school_id","media_id") REFERENCES "public"."media"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_school_id_resolved_by_users_school_id_id_fk" FOREIGN KEY ("school_id","resolved_by") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "announcements_school_window_idx" ON "announcements" USING btree ("school_id","enabled","starts_at","ends_at");--> statement-breakpoint
CREATE INDEX "submissions_school_status_time_idx" ON "submissions" USING btree ("school_id","status","created_at","id");--> statement-breakpoint
CREATE INDEX "submissions_owner_time_idx" ON "submissions" USING btree ("school_id","submitter_id","created_at","id");