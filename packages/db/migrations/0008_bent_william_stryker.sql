CREATE TABLE "dish_media" (
	"school_id" uuid NOT NULL,
	"dish_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"cover" boolean DEFAULT false NOT NULL,
	"alt_text" text DEFAULT '' NOT NULL,
	CONSTRAINT "dish_media_sort_ck" CHECK ("dish_media"."sort_order" >= 0),
	CONSTRAINT "dish_media_alt_ck" CHECK (length("dish_media"."alt_text") <= 300)
);
--> statement-breakpoint
CREATE TABLE "media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"content_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"checksum" text NOT NULL,
	"status" text DEFAULT 'ready' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "media_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "media_type_ck" CHECK ("media"."content_type"='image/webp'),
	CONSTRAINT "media_size_ck" CHECK ("media"."byte_size" BETWEEN 1 AND 4194304),
	CONSTRAINT "media_dimensions_ck" CHECK ("media"."width" BETWEEN 1 AND 4096 AND "media"."height" BETWEEN 1 AND 4096),
	CONSTRAINT "media_status_ck" CHECK ("media"."status" IN ('ready','archived'))
);
--> statement-breakpoint
CREATE TABLE "offering_media" (
	"school_id" uuid NOT NULL,
	"offering_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"cover" boolean DEFAULT false NOT NULL,
	"alt_text" text DEFAULT '' NOT NULL,
	CONSTRAINT "offering_media_sort_ck" CHECK ("offering_media"."sort_order" >= 0),
	CONSTRAINT "offering_media_alt_ck" CHECK (length("offering_media"."alt_text") <= 300)
);
--> statement-breakpoint
CREATE TABLE "stall_media" (
	"school_id" uuid NOT NULL,
	"stall_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"cover" boolean DEFAULT false NOT NULL,
	"alt_text" text DEFAULT '' NOT NULL,
	CONSTRAINT "stall_media_sort_ck" CHECK ("stall_media"."sort_order" >= 0),
	CONSTRAINT "stall_media_alt_ck" CHECK (length("stall_media"."alt_text") <= 300)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "media_school_id_uq" ON "media" USING btree ("school_id","id");--> statement-breakpoint
--> statement-breakpoint
ALTER TABLE "dish_media" ADD CONSTRAINT "dish_media_school_id_dish_id_dishes_school_id_id_fk" FOREIGN KEY ("school_id","dish_id") REFERENCES "public"."dishes"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
--> statement-breakpoint
ALTER TABLE "dish_media" ADD CONSTRAINT "dish_media_school_id_media_id_media_school_id_id_fk" FOREIGN KEY ("school_id","media_id") REFERENCES "public"."media"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_school_id_created_by_users_school_id_id_fk" FOREIGN KEY ("school_id","created_by") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offering_media" ADD CONSTRAINT "offering_media_school_id_offering_id_offerings_school_id_id_fk" FOREIGN KEY ("school_id","offering_id") REFERENCES "public"."offerings"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offering_media" ADD CONSTRAINT "offering_media_school_id_media_id_media_school_id_id_fk" FOREIGN KEY ("school_id","media_id") REFERENCES "public"."media"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stall_media" ADD CONSTRAINT "stall_media_school_id_stall_id_stalls_school_id_id_fk" FOREIGN KEY ("school_id","stall_id") REFERENCES "public"."stalls"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stall_media" ADD CONSTRAINT "stall_media_school_id_media_id_media_school_id_id_fk" FOREIGN KEY ("school_id","media_id") REFERENCES "public"."media"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dish_media_pair_uq" ON "dish_media" USING btree ("dish_id","media_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dish_media_cover_uq" ON "dish_media" USING btree ("dish_id") WHERE "dish_media"."cover";--> statement-breakpoint
CREATE UNIQUE INDEX "offering_media_pair_uq" ON "offering_media" USING btree ("offering_id","media_id");--> statement-breakpoint
CREATE UNIQUE INDEX "offering_media_cover_uq" ON "offering_media" USING btree ("offering_id") WHERE "offering_media"."cover";--> statement-breakpoint
CREATE UNIQUE INDEX "stall_media_pair_uq" ON "stall_media" USING btree ("stall_id","media_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stall_media_cover_uq" ON "stall_media" USING btree ("stall_id") WHERE "stall_media"."cover";