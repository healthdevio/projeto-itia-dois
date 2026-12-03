CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
DO $$
DECLARE
	installed_version text;
BEGIN
	SELECT extversion INTO installed_version
	FROM pg_extension
	WHERE extname = 'vector';

	IF string_to_array(installed_version, '.')::int[] < string_to_array('0.7.0', '.')::int[] THEN
		RAISE EXCEPTION
			'pgvector >= 0.7.0 é necessário para o índice halfvec (versão instalada: %).',
			installed_version;
	END IF;
END
$$;
--> statement-breakpoint
CREATE INDEX "knowledge_chunks_embedding_halfvec_hnsw_idx" ON "knowledge_chunks" USING hnsw (("embedding"::halfvec(2048)) halfvec_cosine_ops) WITH (m=16,ef_construction=64);
