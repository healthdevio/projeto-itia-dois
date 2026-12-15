CREATE TABLE "knowledge_base_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"knowledge_base_id" uuid NOT NULL,
	"version" text NOT NULL,
	"status" text DEFAULT 'building' NOT NULL,
	"manifest_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "knowledge_base_releases_version_nonempty_check" CHECK (length(btrim("knowledge_base_releases"."version")) > 0),
	CONSTRAINT "knowledge_base_releases_status_check" CHECK ("knowledge_base_releases"."status" in ('building', 'validated', 'published', 'superseded', 'failed')),
	CONSTRAINT "knowledge_base_releases_manifest_hash_check" CHECK ("knowledge_base_releases"."manifest_hash" is null or "knowledge_base_releases"."manifest_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "knowledge_base_releases_published_at_check" CHECK (("knowledge_base_releases"."status" in ('published', 'superseded') and "knowledge_base_releases"."published_at" is not null) or ("knowledge_base_releases"."status" in ('building', 'validated', 'failed') and "knowledge_base_releases"."published_at" is null))
);
--> statement-breakpoint
ALTER TABLE "knowledge_bases" ADD COLUMN "scope" text;--> statement-breakpoint
ALTER TABLE "knowledge_bases" ADD COLUMN "host_id" text;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "release_id" uuid;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "source_key" text;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "role" text;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "source_version" text;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD COLUMN "content_hash" text;--> statement-breakpoint
ALTER TABLE "knowledge_base_releases" ADD CONSTRAINT "knowledge_base_releases_knowledge_base_id_knowledge_bases_id_fk" FOREIGN KEY ("knowledge_base_id") REFERENCES "public"."knowledge_bases"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_base_releases_id_base_uq" ON "knowledge_base_releases" USING btree ("id","knowledge_base_id");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_base_releases_base_version_uq" ON "knowledge_base_releases" USING btree ("knowledge_base_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_base_releases_single_published_uq" ON "knowledge_base_releases" USING btree ("knowledge_base_id") WHERE "knowledge_base_releases"."status" = 'published';--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_release_base_fk" FOREIGN KEY ("release_id","knowledge_base_id") REFERENCES "public"."knowledge_base_releases"("id","knowledge_base_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_bases_single_global_uq" ON "knowledge_bases" USING btree ("scope") WHERE "knowledge_bases"."scope" = 'global';--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_bases_single_host_uq" ON "knowledge_bases" USING btree ("host_id") WHERE "knowledge_bases"."scope" = 'host';--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_chunks_document_index_uq" ON "knowledge_chunks" USING btree ("document_id","chunk_index");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_documents_release_source_key_uq" ON "knowledge_documents" USING btree ("release_id","source_key") WHERE "knowledge_documents"."release_id" is not null and "knowledge_documents"."source_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_documents_release_mandatory_guidance_uq" ON "knowledge_documents" USING btree ("release_id") WHERE "knowledge_documents"."release_id" is not null and "knowledge_documents"."role" = 'mandatory_global_guidance';--> statement-breakpoint
ALTER TABLE "knowledge_bases" ADD CONSTRAINT "knowledge_bases_scope_host_consistency_check" CHECK ("knowledge_bases"."scope" is null or ("knowledge_bases"."scope" = 'global' and "knowledge_bases"."host_id" is null) or ("knowledge_bases"."scope" = 'host' and "knowledge_bases"."host_id" is not null and length(btrim("knowledge_bases"."host_id")) > 0));--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_index_nonnegative_check" CHECK ("knowledge_chunks"."chunk_index" >= 0);--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_release_metadata_check" CHECK ("knowledge_documents"."release_id" is null or ("knowledge_documents"."source_key" is not null and length(btrim("knowledge_documents"."source_key")) > 0 and "knowledge_documents"."role" is not null and "knowledge_documents"."role" in ('mandatory_global_guidance', 'complementary') and "knowledge_documents"."source_version" is not null and length(btrim("knowledge_documents"."source_version")) > 0 and "knowledge_documents"."content_hash" is not null and "knowledge_documents"."content_hash" ~ '^[0-9a-f]{64}$'));--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_mandatory_source_key_check" CHECK ("knowledge_documents"."role" is distinct from 'mandatory_global_guidance' or "knowledge_documents"."source_key" = 'omnia/global/core-guidance');
--> statement-breakpoint
CREATE FUNCTION enforce_knowledge_base_scope() RETURNS trigger AS $$
BEGIN
	IF NEW.scope IS NULL THEN
		RAISE EXCEPTION 'knowledge_bases.scope is required for new or reclassified bases';
	END IF;

	IF NEW.scope = 'global' AND NEW.host_id IS NOT NULL THEN
		RAISE EXCEPTION 'global knowledge bases cannot have host_id';
	ELSIF NEW.scope = 'host' AND (NEW.host_id IS NULL OR length(btrim(NEW.host_id)) = 0) THEN
		RAISE EXCEPTION 'host knowledge bases require a non-empty host_id';
	ELSIF NEW.scope NOT IN ('global', 'host') THEN
		RAISE EXCEPTION 'unsupported knowledge base scope: %', NEW.scope;
	END IF;

	IF TG_OP = 'UPDATE'
		AND (OLD.scope IS DISTINCT FROM NEW.scope OR OLD.host_id IS DISTINCT FROM NEW.host_id)
		AND EXISTS (
			SELECT 1 FROM knowledge_base_releases
			WHERE knowledge_base_id = OLD.id
		)
	THEN
		RAISE EXCEPTION 'scope and host_id cannot change after a base has releases';
	END IF;

	RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER knowledge_bases_scope_guard
BEFORE INSERT OR UPDATE OF scope, host_id ON knowledge_bases
FOR EACH ROW EXECUTE FUNCTION enforce_knowledge_base_scope();
--> statement-breakpoint
CREATE FUNCTION enforce_knowledge_release_lifecycle() RETURNS trigger AS $$
DECLARE
	base_scope text;
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.status <> 'building' THEN
			RAISE EXCEPTION 'new knowledge releases must start in building status';
		END IF;
		SELECT scope INTO base_scope
		FROM knowledge_bases WHERE id = NEW.knowledge_base_id
		FOR UPDATE;
		IF base_scope IS NULL THEN
			RAISE EXCEPTION 'a release requires a classified knowledge base';
		END IF;
		RETURN NEW;
	END IF;
	IF TG_OP = 'DELETE' THEN
		IF OLD.status <> 'building' THEN
			RAISE EXCEPTION 'validated or published knowledge releases cannot be deleted';
		END IF;
		RETURN OLD;
	END IF;

	IF NEW.id IS DISTINCT FROM OLD.id
		OR NEW.knowledge_base_id IS DISTINCT FROM OLD.knowledge_base_id
		OR NEW.version IS DISTINCT FROM OLD.version
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
	THEN
		RAISE EXCEPTION 'knowledge release identity is immutable';
	END IF;

	IF OLD.status <> 'building' AND NEW.manifest_hash IS DISTINCT FROM OLD.manifest_hash THEN
		RAISE EXCEPTION 'knowledge release manifest is immutable after building';
	END IF;

	IF NEW.status IS DISTINCT FROM OLD.status THEN
		IF NOT (
			(OLD.status = 'building' AND NEW.status IN ('validated', 'failed'))
			OR (OLD.status = 'validated' AND NEW.status IN ('published', 'failed'))
			OR (OLD.status = 'published' AND NEW.status = 'superseded')
			OR (OLD.status = 'superseded' AND NEW.status = 'published')
		) THEN
			RAISE EXCEPTION 'invalid knowledge release transition: % -> %', OLD.status, NEW.status;
		END IF;

		IF NEW.status = 'validated' THEN
			IF NEW.manifest_hash IS NULL THEN
				RAISE EXCEPTION 'a validated release requires a manifest hash';
			END IF;

			SELECT scope INTO base_scope
			FROM knowledge_bases WHERE id = NEW.knowledge_base_id;
			IF base_scope = 'global' AND NOT EXISTS (
				SELECT 1 FROM knowledge_documents
				WHERE release_id = NEW.id
				  AND role = 'mandatory_global_guidance'
				  AND source_key = 'omnia/global/core-guidance'
			) THEN
				RAISE EXCEPTION 'a global release requires its mandatory guidance document';
			END IF;

			IF EXISTS (
				SELECT d.id
				FROM knowledge_documents d
				LEFT JOIN knowledge_chunks c ON c.document_id = d.id
				WHERE d.release_id = NEW.id
				GROUP BY d.id
				HAVING count(c.id) = 0 OR count(c.embedding) <> count(c.id)
			) THEN
				RAISE EXCEPTION 'every document in a validated release must have chunks with embeddings';
			END IF;
		END IF;

		IF NEW.status = 'published' THEN
			NEW.published_at := now();
		ELSIF NEW.status = 'building' OR NEW.status = 'validated' OR NEW.status = 'failed' THEN
			NEW.published_at := NULL;
		END IF;
	ELSIF NEW.published_at IS DISTINCT FROM OLD.published_at THEN
		RAISE EXCEPTION 'published_at changes only during a release status transition';
	END IF;

	RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER knowledge_base_releases_lifecycle_guard
BEFORE INSERT OR UPDATE OR DELETE ON knowledge_base_releases
FOR EACH ROW EXECUTE FUNCTION enforce_knowledge_release_lifecycle();
--> statement-breakpoint
CREATE FUNCTION enforce_knowledge_document_release_immutability() RETURNS trigger AS $$
DECLARE
	release_status text;
	base_scope text;
BEGIN
	IF TG_OP <> 'INSERT' AND OLD.release_id IS NOT NULL THEN
		SELECT status INTO release_status
		FROM knowledge_base_releases WHERE id = OLD.release_id
		FOR UPDATE;
		IF release_status IS DISTINCT FROM 'building' THEN
			RAISE EXCEPTION 'documents in validated or published releases are immutable';
		END IF;
	END IF;

	IF TG_OP <> 'DELETE' AND NEW.release_id IS NOT NULL THEN
		SELECT r.status, b.scope INTO release_status, base_scope
		FROM knowledge_base_releases r
		JOIN knowledge_bases b ON b.id = r.knowledge_base_id
		WHERE r.id = NEW.release_id
		FOR UPDATE OF r;
		IF release_status IS DISTINCT FROM 'building' THEN
			RAISE EXCEPTION 'documents can only be added to a building release';
		END IF;
		IF NEW.role = 'mandatory_global_guidance' AND base_scope <> 'global' THEN
			RAISE EXCEPTION 'mandatory global guidance can only belong to a global base';
		END IF;
	END IF;

	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER knowledge_documents_release_immutability_guard
BEFORE INSERT OR UPDATE OR DELETE ON knowledge_documents
FOR EACH ROW EXECUTE FUNCTION enforce_knowledge_document_release_immutability();
--> statement-breakpoint
CREATE FUNCTION enforce_knowledge_chunk_release_immutability() RETURNS trigger AS $$
DECLARE
	check_document_id uuid;
	release_status text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		SELECT r.status INTO release_status
		FROM knowledge_documents d
		JOIN knowledge_base_releases r ON r.id = d.release_id
		WHERE d.id = OLD.document_id
		FOR UPDATE OF r;
		IF release_status IS NOT NULL AND release_status <> 'building' THEN
			RAISE EXCEPTION 'chunks in validated or published releases are immutable';
		END IF;
	END IF;

	IF TG_OP <> 'DELETE' THEN
		SELECT r.status INTO release_status
		FROM knowledge_documents d
		JOIN knowledge_base_releases r ON r.id = d.release_id
		WHERE d.id = NEW.document_id
		FOR UPDATE OF r;
		IF release_status IS NOT NULL AND release_status <> 'building' THEN
			RAISE EXCEPTION 'chunks can only be added to a building release';
		END IF;
	END IF;

	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER knowledge_chunks_release_immutability_guard
BEFORE INSERT OR UPDATE OR DELETE ON knowledge_chunks
FOR EACH ROW EXECUTE FUNCTION enforce_knowledge_chunk_release_immutability();
