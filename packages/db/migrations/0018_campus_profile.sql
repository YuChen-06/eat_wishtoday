ALTER TABLE "campuses" ADD COLUMN "address" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "campuses" ADD COLUMN "overview" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "campuses" ADD COLUMN "colleges" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campuses" ADD COLUMN "majors" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campuses" ADD COLUMN "guidance" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campuses" ADD CONSTRAINT "campus_address_ck" CHECK (length("campuses"."address") <= 200);--> statement-breakpoint
ALTER TABLE "campuses" ADD CONSTRAINT "campus_overview_ck" CHECK (length("campuses"."overview") <= 500);--> statement-breakpoint
ALTER TABLE "campuses" ADD CONSTRAINT "campus_colleges_ck" CHECK (jsonb_typeof("campuses"."colleges") = 'array');--> statement-breakpoint
ALTER TABLE "campuses" ADD CONSTRAINT "campus_majors_ck" CHECK (jsonb_typeof("campuses"."majors") = 'array');--> statement-breakpoint
ALTER TABLE "campuses" ADD CONSTRAINT "campus_guidance_ck" CHECK (jsonb_typeof("campuses"."guidance") = 'array');