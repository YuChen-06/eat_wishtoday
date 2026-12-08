CREATE TABLE "admin_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"action" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" uuid NOT NULL,
	"campus_id" uuid,
	"canteen_id" uuid,
	"stall_id" uuid,
	"request_id" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_audit_action_ck" CHECK ("admin_audit_events"."action" IN ('create','update','archive','restore','enable','disable','price.create','schedule.replace','exception.create','media.attach','media.update','media.detach')),
	CONSTRAINT "admin_audit_resource_ck" CHECK ("admin_audit_events"."resource_type" IN ('campus','canteen','floor','stall','dish','offering','price','schedule','exception','media')),
	CONSTRAINT "admin_audit_request_ck" CHECK (length("admin_audit_events"."request_id") BETWEEN 1 AND 200)
);
--> statement-breakpoint
ALTER TABLE "admin_audit_events" ADD CONSTRAINT "admin_audit_events_school_id_actor_user_id_users_school_id_id_fk" FOREIGN KEY ("school_id","actor_user_id") REFERENCES "public"."users"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_audit_events" ADD CONSTRAINT "admin_audit_events_school_id_campus_id_campuses_school_id_id_fk" FOREIGN KEY ("school_id","campus_id") REFERENCES "public"."campuses"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_audit_events" ADD CONSTRAINT "admin_audit_events_school_id_canteen_id_canteens_school_id_id_fk" FOREIGN KEY ("school_id","canteen_id") REFERENCES "public"."canteens"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_audit_events" ADD CONSTRAINT "admin_audit_events_school_id_stall_id_stalls_school_id_id_fk" FOREIGN KEY ("school_id","stall_id") REFERENCES "public"."stalls"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_audit_school_time_idx" ON "admin_audit_events" USING btree ("school_id","occurred_at","id");--> statement-breakpoint
CREATE INDEX "admin_audit_actor_time_idx" ON "admin_audit_events" USING btree ("school_id","actor_user_id","occurred_at","id");--> statement-breakpoint
INSERT INTO permissions(code,description) VALUES ('catalog.audit.read','Read school-scoped catalog operation log') ON CONFLICT(code) DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='catalog_manager' AND p.code='catalog.audit.read'
ON CONFLICT DO NOTHING;
