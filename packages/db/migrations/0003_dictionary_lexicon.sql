CREATE TABLE "dictionary_lexicon" (
	"lang" text NOT NULL,
	"word_norm" text NOT NULL,
	CONSTRAINT "dictionary_lexicon_pkey" PRIMARY KEY("lang","word_norm"),
	CONSTRAINT "dictionary_lexicon_lang_check" CHECK ("dictionary_lexicon"."lang" IN ('en', 'ru'))
);
