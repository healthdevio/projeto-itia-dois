CREATE TABLE "embed_usage" (
	"scope" text NOT NULL,
	"bucket" timestamp with time zone NOT NULL,
	"requests" integer NOT NULL,
	CONSTRAINT "embed_usage_bucket_scope_pk" PRIMARY KEY("bucket","scope")
);
