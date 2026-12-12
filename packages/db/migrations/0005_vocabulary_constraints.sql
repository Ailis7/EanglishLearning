-- DATABASE.md §3: parts the schema builder cannot express.
-- Translation order: unique per word, checked at commit so a reorder can swap ordinals in one transaction.
ALTER TABLE "practice_translation" ADD CONSTRAINT "practice_translation_ordinal_uq"
  UNIQUE ("user_word_id", "ordinal") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
-- The occurrence keeps its copied fingerprint when its reading session is deleted (PostgreSQL 15+ column list).
ALTER TABLE "word_occurrence" ADD CONSTRAINT "word_occurrence_reading_session_fk"
  FOREIGN KEY ("reading_session_id", "pdf_fingerprint")
  REFERENCES "reading_session" ("id", "pdf_fingerprint") ON DELETE SET NULL ("reading_session_id");
