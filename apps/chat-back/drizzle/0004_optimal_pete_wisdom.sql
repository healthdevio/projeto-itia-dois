-- IF NOT EXISTS evita falha em bancos onde a tabela foi criada manualmente
-- antes desta migration existir.
CREATE TABLE IF NOT EXISTS "memories" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"content" text NOT NULL,
	"category" text DEFAULT 'geral' NOT NULL,
	"importance" integer DEFAULT 1 NOT NULL,
	"context" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "memories_user_id_idx" ON "memories" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "memories_user_category_idx" ON "memories" USING btree ("user_id","category");