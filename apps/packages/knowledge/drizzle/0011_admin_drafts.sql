CREATE TABLE knowledge_hosts (
 host_id text PRIMARY KEY, tenant_id text NOT NULL, name text NOT NULL,
 base_id uuid NOT NULL UNIQUE REFERENCES knowledge_bases(id),
 UNIQUE(tenant_id,host_id,base_id)
);
CREATE TABLE knowledge_agents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), host_id text NOT NULL REFERENCES knowledge_hosts(host_id),
 name text NOT NULL, UNIQUE(host_id,name)
);
CREATE TABLE knowledge_drafts (
 base_id uuid PRIMARY KEY REFERENCES knowledge_hosts(base_id),
 release_id uuid UNIQUE NOT NULL, parent_id uuid,
 FOREIGN KEY(release_id,base_id) REFERENCES knowledge_base_releases(id,knowledge_base_id),
 FOREIGN KEY(parent_id,base_id) REFERENCES knowledge_base_releases(id,knowledge_base_id)
);
CREATE TABLE knowledge_actions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor text NOT NULL, tenant_id text NOT NULL,
 host_id text NOT NULL, action text NOT NULL, resource text, created_at timestamptz DEFAULT now()
);
-- Legacy in-flight requests did not have a recoverable source key or a cumulative draft.
UPDATE knowledge_uploads SET status='failed', failure_message='Envio anterior interrompido. Envie novamente.',
 metadata=coalesce(metadata,'{}'::jsonb)||'{"stage":"failed","retry":false}'::jsonb
 WHERE status IN ('received','processing') AND NOT (coalesce(metadata,'{}'::jsonb) ? 'key');
ALTER TABLE knowledge_uploads ADD CONSTRAINT upload_owner FOREIGN KEY(tenant_id,host_id,knowledge_base_id)
 REFERENCES knowledge_hosts(tenant_id,host_id,base_id) NOT VALID,
 ADD CONSTRAINT upload_release FOREIGN KEY(release_id,knowledge_base_id)
 REFERENCES knowledge_base_releases(id,knowledge_base_id) NOT VALID;
CREATE INDEX upload_queue ON knowledge_uploads(status,updated_at) WHERE status IN ('received','processing');
--> statement-breakpoint
CREATE FUNCTION guard_admin_draft() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='validated' AND OLD.status='building' AND EXISTS(
 SELECT FROM knowledge_uploads WHERE release_id=NEW.id AND status<>'ready' AND metadata->>'stage' IS DISTINCT FROM 'discarded'
 ) THEN RAISE EXCEPTION 'unfinished uploads'; END IF;
 IF NEW.status='published' THEN DELETE FROM knowledge_drafts WHERE release_id=NEW.id; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER admin_draft_guard AFTER UPDATE ON knowledge_base_releases FOR EACH ROW EXECUTE FUNCTION guard_admin_draft();
--> statement-breakpoint
CREATE TABLE knowledge_requests (
 base_id uuid REFERENCES knowledge_hosts(base_id), request_key text, fingerprint text NOT NULL,
 upload_id uuid NOT NULL REFERENCES knowledge_uploads(id), PRIMARY KEY(base_id,request_key)
);
DROP INDEX knowledge_uploads_host_hash_uq;
CREATE INDEX knowledge_uploads_host_hash_idx ON knowledge_uploads(host_id,sha256);
