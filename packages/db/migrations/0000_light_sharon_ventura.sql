CREATE TABLE "availability_exceptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offering_id" uuid NOT NULL,
	"local_date" date NOT NULL,
	"start_minute" integer NOT NULL,
	"end_minute" integer NOT NULL,
	"kind" text NOT NULL,
	CONSTRAINT "exception_kind_ck" CHECK ("availability_exceptions"."kind" IN ('open','closed')),
	CONSTRAINT "exception_minutes_ck" CHECK ("availability_exceptions"."start_minute" BETWEEN 0 AND 1439 AND "availability_exceptions"."end_minute" BETWEEN 1 AND 1440 AND "availability_exceptions"."start_minute" < "availability_exceptions"."end_minute")
);
--> statement-breakpoint
CREATE TABLE "campuses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "canteens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "command_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"operation" text NOT NULL,
	"key" text NOT NULL,
	"digest" text NOT NULL,
	"status_code" integer NOT NULL,
	"response" jsonb,
	"headers" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "decision_acceptances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"offering_id" uuid NOT NULL,
	"draw_id" uuid NOT NULL,
	"snapshot" jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"session_revision" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "acceptance_status_ck" CHECK ("decision_acceptances"."status" IN ('active','superseded','cancelled','fulfilled'))
);
--> statement-breakpoint
CREATE TABLE "decision_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid,
	"operation_id" uuid NOT NULL,
	"type" text NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"payload" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "decision_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"campus_id" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"filters" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"excluded_dish_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"excluded_stall_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"latest_draw_id" uuid,
	"latest_offering_id" uuid,
	"latest_draw_snapshot" jsonb,
	"catalog_revision" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_status_ck" CHECK ("decision_sessions"."status" IN ('open','closed'))
);
--> statement-breakpoint
CREATE TABLE "dishes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"name" text NOT NULL,
	"canonical_key" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "floors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"canteen_id" uuid NOT NULL,
	"label" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "meal_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"offering_id" uuid,
	"acceptance_id" uuid,
	"source" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meal_source_ck" CHECK (("meal_logs"."source" = 'acceptance' AND "meal_logs"."acceptance_id" IS NOT NULL) OR ("meal_logs"."source" = 'manual' AND "meal_logs"."acceptance_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "offering_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offering_id" uuid NOT NULL,
	"weekday" integer NOT NULL,
	"start_minute" integer NOT NULL,
	"end_minute" integer NOT NULL,
	"overnight" boolean DEFAULT false NOT NULL,
	"effective_from" date,
	"effective_until" date,
	CONSTRAINT "schedule_day_ck" CHECK ("offering_schedules"."weekday" BETWEEN 0 AND 6),
	CONSTRAINT "schedule_minutes_ck" CHECK ("offering_schedules"."start_minute" BETWEEN 0 AND 1439 AND "offering_schedules"."end_minute" BETWEEN 0 AND 1440 AND (("offering_schedules"."overnight" AND "offering_schedules"."end_minute" <= "offering_schedules"."start_minute") OR (NOT "offering_schedules"."overnight" AND "offering_schedules"."start_minute" < "offering_schedules"."end_minute"))),
	CONSTRAINT "schedule_dates_ck" CHECK ("offering_schedules"."effective_until" IS NULL OR "offering_schedules"."effective_from" IS NULL OR "offering_schedules"."effective_from" < "offering_schedules"."effective_until")
);
--> statement-breakpoint
CREATE TABLE "offerings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"dish_id" uuid NOT NULL,
	"stall_id" uuid NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "price_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offering_id" uuid NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"currency" text DEFAULT 'CNY' NOT NULL,
	"valid_from" timestamp with time zone NOT NULL,
	"valid_until" timestamp with time zone,
	CONSTRAINT "price_amount_ck" CHECK ("price_history"."amount" >= 0),
	CONSTRAINT "price_currency_ck" CHECK ("price_history"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "price_interval_ck" CHECK ("price_history"."valid_until" IS NULL OR "price_history"."valid_from" < "price_history"."valid_until")
);
--> statement-breakpoint
CREATE TABLE "ratings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"offering_id" uuid NOT NULL,
	"score" integer NOT NULL,
	"comment" text,
	"status" text DEFAULT 'active' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rating_score_ck" CHECK ("ratings"."score" BETWEEN 1 AND 5),
	CONSTRAINT "rating_status_ck" CHECK ("ratings"."status" IN ('active','revoked')),
	CONSTRAINT "rating_comment_ck" CHECK (length("ratings"."comment") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "schools" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"timezone" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone,
	"catalog_revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "schools_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "stalls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"floor_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"nickname" text NOT NULL,
	"default_campus_id" uuid,
	"revision" integer DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE INDEX "exceptions_offering_idx" ON "availability_exceptions" USING btree ("offering_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "campuses_school_id_uq" ON "campuses" USING btree ("school_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "campuses_school_slug_uq" ON "campuses" USING btree ("school_id","slug");
--> statement-breakpoint
CREATE UNIQUE INDEX "canteens_school_id_uq" ON "canteens" USING btree ("school_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "canteens_campus_slug_uq" ON "canteens" USING btree ("campus_id","slug");
--> statement-breakpoint
CREATE UNIQUE INDEX "command_owner_operation_key_uq" ON "command_receipts" USING btree ("user_id","operation","key");
--> statement-breakpoint
CREATE UNIQUE INDEX "acceptances_school_id_uq" ON "decision_acceptances" USING btree ("school_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "acceptances_owner_uq" ON "decision_acceptances" USING btree ("school_id","user_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "one_active_acceptance" ON "decision_acceptances" USING btree ("session_id") WHERE "decision_acceptances"."status" = 'active';
--> statement-breakpoint
CREATE UNIQUE INDEX "event_operation_type_uq" ON "decision_events" USING btree ("operation_id","type");
--> statement-breakpoint
CREATE INDEX "events_school_received_idx" ON "decision_events" USING btree ("school_id","received_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_school_id_uq" ON "decision_sessions" USING btree ("school_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_owner_uq" ON "decision_sessions" USING btree ("school_id","user_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "dishes_school_id_uq" ON "dishes" USING btree ("school_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "dishes_canonical_uq" ON "dishes" USING btree ("school_id","canonical_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "floors_school_id_uq" ON "floors" USING btree ("school_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "floors_canteen_label_uq" ON "floors" USING btree ("canteen_id","label");
--> statement-breakpoint
CREATE UNIQUE INDEX "meal_acceptance_uq" ON "meal_logs" USING btree ("acceptance_id");
--> statement-breakpoint
CREATE INDEX "meals_owner_date_idx" ON "meal_logs" USING btree ("school_id","user_id","occurred_at","id");
--> statement-breakpoint
CREATE INDEX "schedules_offering_idx" ON "offering_schedules" USING btree ("offering_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "schedule_unique" ON "offering_schedules" USING btree ("offering_id","weekday","start_minute","end_minute","overnight",coalesce("effective_from", '-infinity'::date),coalesce("effective_until", 'infinity'::date));
--> statement-breakpoint
CREATE UNIQUE INDEX "offerings_school_id_uq" ON "offerings" USING btree ("school_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "offering_dish_stall_uq" ON "offerings" USING btree ("school_id","dish_id","stall_id");
--> statement-breakpoint
CREATE INDEX "offerings_school_active_idx" ON "offerings" USING btree ("school_id","id") WHERE "offerings"."enabled" AND "offerings"."archived_at" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "price_start_uq" ON "price_history" USING btree ("offering_id","valid_from");
--> statement-breakpoint
CREATE UNIQUE INDEX "rating_user_offering_uq" ON "ratings" USING btree ("user_id","offering_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "stalls_school_id_uq" ON "stalls" USING btree ("school_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "stalls_floor_slug_uq" ON "stalls" USING btree ("floor_id","slug");
--> statement-breakpoint
CREATE UNIQUE INDEX "users_school_id_uq" ON "users" USING btree ("school_id","id");
--> statement-breakpoint
ALTER TABLE "availability_exceptions" ADD CONSTRAINT "availability_exceptions_offering_id_offerings_id_fk" FOREIGN KEY ("offering_id") REFERENCES "public"."offerings"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "campuses" ADD CONSTRAINT "campuses_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "canteens" ADD CONSTRAINT "canteens_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "canteens" ADD CONSTRAINT "canteens_school_id_campus_id_campuses_school_id_id_fk" FOREIGN KEY ("school_id","campus_id") REFERENCES "public"."campuses"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "command_receipts" ADD CONSTRAINT "command_receipts_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "command_receipts" ADD CONSTRAINT "command_receipts_school_id_user_id_users_school_id_id_fk" FOREIGN KEY ("school_id","user_id") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "decision_acceptances" ADD CONSTRAINT "decision_acceptances_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "decision_acceptances" ADD CONSTRAINT "decision_acceptances_school_id_user_id_session_id_decision_sessions_school_id_user_id_id_fk" FOREIGN KEY ("school_id","user_id","session_id") REFERENCES "public"."decision_sessions"("school_id","user_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "decision_acceptances" ADD CONSTRAINT "decision_acceptances_school_id_offering_id_offerings_school_id_id_fk" FOREIGN KEY ("school_id","offering_id") REFERENCES "public"."offerings"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "decision_events" ADD CONSTRAINT "decision_events_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "decision_events" ADD CONSTRAINT "decision_events_school_id_user_id_users_school_id_id_fk" FOREIGN KEY ("school_id","user_id") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "decision_events" ADD CONSTRAINT "decision_events_school_id_session_id_decision_sessions_school_id_id_fk" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."decision_sessions"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "decision_sessions" ADD CONSTRAINT "decision_sessions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "decision_sessions" ADD CONSTRAINT "decision_sessions_school_id_user_id_users_school_id_id_fk" FOREIGN KEY ("school_id","user_id") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "decision_sessions" ADD CONSTRAINT "decision_sessions_school_id_campus_id_campuses_school_id_id_fk" FOREIGN KEY ("school_id","campus_id") REFERENCES "public"."campuses"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "decision_sessions" ADD CONSTRAINT "decision_sessions_school_id_latest_offering_id_offerings_school_id_id_fk" FOREIGN KEY ("school_id","latest_offering_id") REFERENCES "public"."offerings"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "dishes" ADD CONSTRAINT "dishes_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "floors" ADD CONSTRAINT "floors_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "floors" ADD CONSTRAINT "floors_school_id_canteen_id_canteens_school_id_id_fk" FOREIGN KEY ("school_id","canteen_id") REFERENCES "public"."canteens"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "meal_logs" ADD CONSTRAINT "meal_logs_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "meal_logs" ADD CONSTRAINT "meal_logs_school_id_user_id_users_school_id_id_fk" FOREIGN KEY ("school_id","user_id") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "meal_logs" ADD CONSTRAINT "meal_logs_school_id_offering_id_offerings_school_id_id_fk" FOREIGN KEY ("school_id","offering_id") REFERENCES "public"."offerings"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "meal_logs" ADD CONSTRAINT "meal_logs_school_id_user_id_acceptance_id_decision_acceptances_school_id_user_id_id_fk" FOREIGN KEY ("school_id","user_id","acceptance_id") REFERENCES "public"."decision_acceptances"("school_id","user_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "offering_schedules" ADD CONSTRAINT "offering_schedules_offering_id_offerings_id_fk" FOREIGN KEY ("offering_id") REFERENCES "public"."offerings"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "offerings" ADD CONSTRAINT "offerings_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "offerings" ADD CONSTRAINT "offerings_school_id_dish_id_dishes_school_id_id_fk" FOREIGN KEY ("school_id","dish_id") REFERENCES "public"."dishes"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "offerings" ADD CONSTRAINT "offerings_school_id_stall_id_stalls_school_id_id_fk" FOREIGN KEY ("school_id","stall_id") REFERENCES "public"."stalls"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_offering_id_offerings_id_fk" FOREIGN KEY ("offering_id") REFERENCES "public"."offerings"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_school_id_user_id_users_school_id_id_fk" FOREIGN KEY ("school_id","user_id") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_school_id_offering_id_offerings_school_id_id_fk" FOREIGN KEY ("school_id","offering_id") REFERENCES "public"."offerings"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "stalls" ADD CONSTRAINT "stalls_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "stalls" ADD CONSTRAINT "stalls_school_id_floor_id_floors_school_id_id_fk" FOREIGN KEY ("school_id","floor_id") REFERENCES "public"."floors"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_school_id_default_campus_id_campuses_school_id_id_fk" FOREIGN KEY ("school_id","default_campus_id") REFERENCES "public"."campuses"("school_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint

-- Reviewed generated migration: create referenced unique indexes before composite FKs.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE price_history ADD CONSTRAINT price_history_no_overlap EXCLUDE USING gist (offering_id WITH =, tstzrange(valid_from, valid_until, '[)') WITH &&);
--> statement-breakpoint
ALTER TABLE availability_exceptions ADD CONSTRAINT availability_exception_no_overlap EXCLUDE USING gist (offering_id WITH =, local_date WITH =, int4range(start_minute, end_minute, '[)') WITH &&);
--> statement-breakpoint
CREATE FUNCTION protect_meal_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'meal log facts are immutable; correction policy is not enabled' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER meal_history_immutable BEFORE UPDATE OR DELETE ON meal_logs FOR EACH ROW EXECUTE FUNCTION protect_meal_history();
--> statement-breakpoint
CREATE FUNCTION protect_acceptance_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.school_id IS DISTINCT FROM OLD.school_id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.session_id IS DISTINCT FROM OLD.session_id OR NEW.offering_id IS DISTINCT FROM OLD.offering_id OR NEW.draw_id IS DISTINCT FROM OLD.draw_id OR NEW.snapshot IS DISTINCT FROM OLD.snapshot THEN
    RAISE EXCEPTION 'acceptance provenance is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER acceptance_snapshot_immutable BEFORE UPDATE ON decision_acceptances FOR EACH ROW EXECUTE FUNCTION protect_acceptance_snapshot();
--> statement-breakpoint
CREATE FUNCTION protect_decision_events() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'decision events are append-only' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER decision_events_append_only BEFORE UPDATE OR DELETE ON decision_events FOR EACH ROW EXECUTE FUNCTION protect_decision_events();
