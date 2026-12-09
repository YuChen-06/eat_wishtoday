ALTER TABLE "offerings" ADD COLUMN "pricing_note" text;--> statement-breakpoint
ALTER TABLE "offerings" ADD CONSTRAINT "offering_pricing_note_ck" CHECK ("offerings"."pricing_note" IS NULL OR ("offerings"."pricing_mode" = 'variable' AND char_length("offerings"."pricing_note") <= 200 AND "offerings"."pricing_note" ~ '[^[:space:]]' AND "offerings"."pricing_note" !~ E'[\r\n]'));
