CREATE TABLE "admin_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"scope_kind" text NOT NULL,
	"campus_id" uuid,
	"canteen_id" uuid,
	"stall_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "admin_grant_scope_ck" CHECK (("admin_grants"."scope_kind"='school' AND "admin_grants"."campus_id" IS NULL AND "admin_grants"."canteen_id" IS NULL AND "admin_grants"."stall_id" IS NULL) OR ("admin_grants"."scope_kind"='campus' AND "admin_grants"."campus_id" IS NOT NULL AND "admin_grants"."canteen_id" IS NULL AND "admin_grants"."stall_id" IS NULL) OR ("admin_grants"."scope_kind"='canteen' AND "admin_grants"."campus_id" IS NULL AND "admin_grants"."canteen_id" IS NOT NULL AND "admin_grants"."stall_id" IS NULL) OR ("admin_grants"."scope_kind"='stall' AND "admin_grants"."campus_id" IS NULL AND "admin_grants"."canteen_id" IS NULL AND "admin_grants"."stall_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "permissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"description" text NOT NULL,
	CONSTRAINT "permissions_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "role_permissions" (
	"role_id" uuid NOT NULL,
	"permission_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "roles_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "admin_grants" ADD CONSTRAINT "admin_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_grants" ADD CONSTRAINT "admin_grants_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_grants" ADD CONSTRAINT "admin_grants_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_grants" ADD CONSTRAINT "admin_grants_school_id_campus_id_campuses_school_id_id_fk" FOREIGN KEY ("school_id","campus_id") REFERENCES "public"."campuses"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_grants" ADD CONSTRAINT "admin_grants_school_id_canteen_id_canteens_school_id_id_fk" FOREIGN KEY ("school_id","canteen_id") REFERENCES "public"."canteens"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_grants" ADD CONSTRAINT "admin_grants_school_id_stall_id_stalls_school_id_id_fk" FOREIGN KEY ("school_id","stall_id") REFERENCES "public"."stalls"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."permissions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_grants_user_live_idx" ON "admin_grants" USING btree ("user_id") WHERE "admin_grants"."revoked_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "admin_grant_live_scope_uq" ON "admin_grants" USING btree ("user_id","role_id","school_id","scope_kind",coalesce("campus_id",'00000000-0000-0000-0000-000000000000'::uuid),coalesce("canteen_id",'00000000-0000-0000-0000-000000000000'::uuid),coalesce("stall_id",'00000000-0000-0000-0000-000000000000'::uuid)) WHERE "admin_grants"."revoked_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "role_permission_pair_uq" ON "role_permissions" USING btree ("role_id","permission_id");