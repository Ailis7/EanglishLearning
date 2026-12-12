CREATE TABLE "card" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "card_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_word_id" integer NOT NULL,
	"direction" text NOT NULL,
	"fsrs_model" text DEFAULT 'FSRS-6' NOT NULL,
	"state" smallint NOT NULL,
	"schedule_status" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"stability" double precision NOT NULL,
	"difficulty" double precision NOT NULL,
	"scheduled_days" double precision NOT NULL,
	"learning_step" integer NOT NULL,
	"reps" integer NOT NULL,
	"lapses" integer NOT NULL,
	"last_review_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_word_direction_uq" UNIQUE("user_word_id","direction"),
	CONSTRAINT "card_id_word_uq" UNIQUE("id","user_word_id"),
	CONSTRAINT "card_direction_check" CHECK ("card"."direction" IN ('ru_en', 'en_ru')),
	CONSTRAINT "card_fsrs_model_check" CHECK ("card"."fsrs_model" IN ('FSRS-6')),
	CONSTRAINT "card_state_check" CHECK ("card"."state" BETWEEN 0 AND 3),
	CONSTRAINT "card_schedule_status_check" CHECK ("card"."schedule_status" IN ('new', 'learning', 'review')),
	CONSTRAINT "card_stability_check" CHECK ("card"."stability" >= 0),
	CONSTRAINT "card_difficulty_check" CHECK ("card"."difficulty" BETWEEN 0 AND 10),
	CONSTRAINT "card_scheduled_days_check" CHECK ("card"."scheduled_days" >= 0),
	CONSTRAINT "card_learning_step_check" CHECK ("card"."learning_step" >= 0),
	CONSTRAINT "card_reps_check" CHECK ("card"."reps" >= 0 AND "card"."lapses" >= 0),
	CONSTRAINT "card_last_review_check" CHECK (("card"."state" = 0) = ("card"."last_review_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "practice_translation" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "practice_translation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_word_id" integer NOT NULL,
	"text" text NOT NULL,
	"text_norm" text NOT NULL,
	"pos" text,
	"sense_gloss" text,
	"origin" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"ordinal" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "practice_translation_text_uq" UNIQUE("user_word_id","text_norm"),
	CONSTRAINT "practice_translation_text_length" CHECK (char_length("practice_translation"."text") BETWEEN 1 AND 120),
	CONSTRAINT "practice_translation_origin_check" CHECK ("practice_translation"."origin" IN ('dictionary', 'user'))
);
--> statement-breakpoint
CREATE TABLE "reading_session" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reading_session_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"pdf_fingerprint" text NOT NULL,
	"file_name" text NOT NULL,
	"page_count" integer NOT NULL,
	"file_size" bigint NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reading_session_id_fingerprint_uq" UNIQUE("id","pdf_fingerprint"),
	CONSTRAINT "reading_session_page_count" CHECK ("reading_session"."page_count" >= 1)
);
--> statement-breakpoint
CREATE TABLE "review_log" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "review_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"card_id" integer NOT NULL,
	"attempt_id" integer,
	"rating" smallint NOT NULL,
	"review_time" timestamp with time zone NOT NULL,
	"pre_state" smallint NOT NULL,
	"pre_schedule_status" text NOT NULL,
	"pre_due_at" timestamp with time zone NOT NULL,
	"pre_stability" double precision NOT NULL,
	"pre_difficulty" double precision NOT NULL,
	"pre_scheduled_days" double precision NOT NULL,
	"pre_learning_step" integer NOT NULL,
	"pre_reps" integer NOT NULL,
	"pre_lapses" integer NOT NULL,
	"pre_last_review_at" timestamp with time zone,
	"rolled_back" boolean DEFAULT false NOT NULL,
	CONSTRAINT "review_log_attempt_uq" UNIQUE("attempt_id"),
	CONSTRAINT "review_log_rating_check" CHECK ("review_log"."rating" IN (0, 1, 2, 3)),
	CONSTRAINT "review_log_manual_check" CHECK (("review_log"."rating" = 0) = ("review_log"."attempt_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "user_word" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "user_word_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"text" text NOT NULL,
	"text_norm" text NOT NULL,
	"text_compact" text NOT NULL,
	"word_count" smallint NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_word_text_compact_uq" UNIQUE("text_compact"),
	CONSTRAINT "user_word_text_length" CHECK (char_length("user_word"."text") BETWEEN 1 AND 80),
	CONSTRAINT "user_word_word_count" CHECK ("user_word"."word_count" BETWEEN 1 AND 8),
	CONSTRAINT "user_word_status_check" CHECK ("user_word"."status" IN ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "word_occurrence" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "word_occurrence_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_word_id" integer NOT NULL,
	"reading_session_id" integer,
	"pdf_fingerprint" text NOT NULL,
	"file_name" text NOT NULL,
	"page_number" integer NOT NULL,
	"selected_text" text NOT NULL,
	"context_sentence" text NOT NULL,
	"context_hash" uuid NOT NULL,
	"selection_start" integer NOT NULL,
	"selection_end" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "word_occurrence_uq" UNIQUE("user_word_id","pdf_fingerprint","page_number","context_hash"),
	CONSTRAINT "word_occurrence_page_number" CHECK ("word_occurrence"."page_number" >= 1),
	CONSTRAINT "word_occurrence_context_length" CHECK (char_length("word_occurrence"."context_sentence") <= 300),
	CONSTRAINT "word_occurrence_selection" CHECK (0 <= "word_occurrence"."selection_start" AND "word_occurrence"."selection_start" < "word_occurrence"."selection_end")
);
--> statement-breakpoint
ALTER TABLE "card" ADD CONSTRAINT "card_user_word_id_user_word_id_fk" FOREIGN KEY ("user_word_id") REFERENCES "public"."user_word"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "practice_translation" ADD CONSTRAINT "practice_translation_user_word_id_user_word_id_fk" FOREIGN KEY ("user_word_id") REFERENCES "public"."user_word"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_log" ADD CONSTRAINT "review_log_card_id_card_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."card"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "word_occurrence" ADD CONSTRAINT "word_occurrence_user_word_id_user_word_id_fk" FOREIGN KEY ("user_word_id") REFERENCES "public"."user_word"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "practice_translation_text_trgm_idx" ON "practice_translation" USING gin ("text_norm" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "reading_session_fingerprint_idx" ON "reading_session" USING btree ("pdf_fingerprint");--> statement-breakpoint
CREATE INDEX "review_log_card_idx" ON "review_log" USING btree ("card_id","review_time","id");--> statement-breakpoint
CREATE INDEX "user_word_text_trgm_idx" ON "user_word" USING gin ("text_norm" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "word_occurrence_fingerprint_idx" ON "word_occurrence" USING btree ("pdf_fingerprint","user_word_id");