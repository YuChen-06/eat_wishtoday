ALTER TABLE meal_logs ADD COLUMN revision integer NOT NULL DEFAULT 1;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION protect_meal_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('app.meal_log_delete', true) = 'on' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'meal log deletion requires the owner correction workflow' USING ERRCODE = '23514';
  END IF;
  IF current_setting('app.meal_log_correction', true) = 'on'
    AND NEW.id = OLD.id
    AND NEW.school_id = OLD.school_id
    AND NEW.user_id = OLD.user_id
    AND NEW.acceptance_id IS NOT DISTINCT FROM OLD.acceptance_id
    AND NEW.source = OLD.source
    AND NEW.source_local_id IS NOT DISTINCT FROM OLD.source_local_id
    AND NEW.recorded_at = OLD.recorded_at
    AND NEW.revision = OLD.revision + 1
    AND (OLD.source = 'manual' OR NEW.offering_id IS NOT DISTINCT FROM OLD.offering_id)
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'meal log update requires the owner correction workflow' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION protect_decision_events() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.type = 'meal_logged'
    AND OLD.operation_id = current_setting('app.meal_log_delete_id', true)::uuid
  THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'decision events are append-only' USING ERRCODE = '23514';
END $$;
