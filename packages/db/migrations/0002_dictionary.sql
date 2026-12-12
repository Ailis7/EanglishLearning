CREATE TABLE "dictionary_entry" (
	"id" bigint PRIMARY KEY NOT NULL,
	"source_id" smallint NOT NULL,
	"headword" text NOT NULL,
	"headword_norm" text NOT NULL,
	"headword_compact" text NOT NULL,
	"pos" text NOT NULL,
	"ipa" text[] DEFAULT '{}'::text[] NOT NULL,
	"word_count" smallint NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"source_ref" text NOT NULL,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dictionary_form" (
	"id" bigint PRIMARY KEY NOT NULL,
	"source_id" smallint NOT NULL,
	"lang" text NOT NULL,
	"form_norm" text NOT NULL,
	"lemma_norm" text NOT NULL,
	"kind" text NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	CONSTRAINT "dictionary_form_lang_check" CHECK ("dictionary_form"."lang" IN ('en', 'ru')),
	CONSTRAINT "dictionary_form_kind_check" CHECK ("dictionary_form"."kind" IN ('inflection', 'spelling_variant', 'misspelling', 'aspect_pair'))
);
--> statement-breakpoint
CREATE TABLE "dictionary_sense" (
	"id" bigint PRIMARY KEY NOT NULL,
	"entry_id" bigint NOT NULL,
	"ordinal" smallint NOT NULL,
	"gloss" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"examples" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dictionary_source" (
	"id" smallint PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"version" text NOT NULL,
	"license" text NOT NULL,
	"license_url" text NOT NULL,
	"attribution" text NOT NULL,
	"source_url" text NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dictionary_source_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "dictionary_translation" (
	"id" bigint PRIMARY KEY NOT NULL,
	"sense_id" bigint NOT NULL,
	"lang" text NOT NULL,
	"text" text NOT NULL,
	"text_norm" text NOT NULL,
	"sense_hint" text,
	"source_id" smallint NOT NULL,
	CONSTRAINT "dictionary_translation_lang_check" CHECK ("dictionary_translation"."lang" = 'ru')
);
--> statement-breakpoint
ALTER TABLE "dictionary_entry" ADD CONSTRAINT "dictionary_entry_source_id_dictionary_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."dictionary_source"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dictionary_form" ADD CONSTRAINT "dictionary_form_source_id_dictionary_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."dictionary_source"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dictionary_sense" ADD CONSTRAINT "dictionary_sense_entry_id_dictionary_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."dictionary_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dictionary_translation" ADD CONSTRAINT "dictionary_translation_sense_id_dictionary_sense_id_fk" FOREIGN KEY ("sense_id") REFERENCES "public"."dictionary_sense"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dictionary_translation" ADD CONSTRAINT "dictionary_translation_source_id_dictionary_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."dictionary_source"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dictionary_entry_headword_norm_idx" ON "dictionary_entry" USING btree ("headword_norm" text_pattern_ops);--> statement-breakpoint
CREATE INDEX "dictionary_entry_headword_compact_idx" ON "dictionary_entry" USING btree ("headword_compact");--> statement-breakpoint
CREATE INDEX "dictionary_entry_headword_trgm_idx" ON "dictionary_entry" USING gin ("headword_norm" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "dictionary_entry_source_ref_uq" ON "dictionary_entry" USING btree ("source_id","source_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "dictionary_form_uq" ON "dictionary_form" USING btree ("lang","form_norm","lemma_norm","kind","source_id");--> statement-breakpoint
CREATE INDEX "dictionary_form_lemma_idx" ON "dictionary_form" USING btree ("lang","lemma_norm");--> statement-breakpoint
CREATE INDEX "dictionary_form_source_idx" ON "dictionary_form" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "dictionary_sense_entry_idx" ON "dictionary_sense" USING btree ("entry_id","ordinal");--> statement-breakpoint
CREATE INDEX "dictionary_translation_sense_idx" ON "dictionary_translation" USING btree ("sense_id");--> statement-breakpoint
CREATE INDEX "dictionary_translation_text_norm_idx" ON "dictionary_translation" USING btree ("text_norm");--> statement-breakpoint
CREATE INDEX "dictionary_translation_source_idx" ON "dictionary_translation" USING btree ("source_id");