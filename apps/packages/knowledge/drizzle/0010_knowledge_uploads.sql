CREATE TABLE "knowledge_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"host_id" text NOT NULL,
	"knowledge_base_id" uuid NOT NULL,
	"release_id" uuid,
	"document_id" uuid,
	"storage_key" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"sha256" text NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"failure_message" text,
	"extracted_pages" integer,
	"chunk_count" integer,
	"metadata" jsonb,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_uploads_status_check" CHECK ("knowledge_uploads"."status" in ('received', 'processing', 'ready', 'failed')),
	CONSTRAINT "knowledge_uploads_size_check" CHECK ("knowledge_uploads"."byte_size" >= 0),
	CONSTRAINT "knowledge_uploads_hash_check" CHECK ("knowledge_uploads"."sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "knowledge_uploads" ADD CONSTRAINT "knowledge_uploads_knowledge_base_id_knowledge_bases_id_fk" FOREIGN KEY ("knowledge_base_id") REFERENCES "public"."knowledge_bases"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_uploads" ADD CONSTRAINT "knowledge_uploads_release_id_knowledge_base_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."knowledge_base_releases"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_uploads" ADD CONSTRAINT "knowledge_uploads_document_id_knowledge_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."knowledge_documents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_uploads_host_idempotency_uq" ON "knowledge_uploads" USING btree ("host_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_uploads_host_hash_uq" ON "knowledge_uploads" USING btree ("host_id","sha256");--> statement-breakpoint
CREATE INDEX "knowledge_uploads_tenant_host_created_idx" ON "knowledge_uploads" USING btree ("tenant_id","host_id","created_at");
