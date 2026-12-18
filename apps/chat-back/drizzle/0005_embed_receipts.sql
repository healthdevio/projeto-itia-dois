CREATE TABLE "embed_receipts" (
	"digest" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "embed_receipts_expiry" ON "embed_receipts" USING btree ("expires_at");