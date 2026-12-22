ALTER TABLE "knowledge_agents" ADD CONSTRAINT "knowledge_agents_id_host_uq" UNIQUE("id","host_id");--> statement-breakpoint
ALTER TABLE "knowledge_hosts" ADD CONSTRAINT "knowledge_hosts_tenant_host_uq" UNIQUE("tenant_id","host_id");--> statement-breakpoint
CREATE TABLE "knowledge_agent_configs" (
	"agent_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"host_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"welcome_message" text NOT NULL,
	"widget_title" text NOT NULL,
	"theme" text DEFAULT 'auto' NOT NULL,
	"custom_instructions" text DEFAULT '' NOT NULL,
	"scope" text DEFAULT '' NOT NULL,
	"boundaries" text DEFAULT '' NOT NULL,
	"insufficient_evidence_message" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_agent_configs_theme_check" CHECK ("knowledge_agent_configs"."theme" in ('auto', 'light', 'dark')),
	CONSTRAINT "knowledge_agent_configs_name_check" CHECK (length(btrim("knowledge_agent_configs"."name")) between 1 and 80),
	CONSTRAINT "knowledge_agent_configs_description_check" CHECK (length("knowledge_agent_configs"."description") <= 240),
	CONSTRAINT "knowledge_agent_configs_welcome_check" CHECK (length(btrim("knowledge_agent_configs"."welcome_message")) between 1 and 500),
	CONSTRAINT "knowledge_agent_configs_widget_title_check" CHECK (length(btrim("knowledge_agent_configs"."widget_title")) between 1 and 80),
	CONSTRAINT "knowledge_agent_configs_custom_instructions_check" CHECK (length("knowledge_agent_configs"."custom_instructions") <= 4000),
	CONSTRAINT "knowledge_agent_configs_scope_check" CHECK (length("knowledge_agent_configs"."scope") <= 1200),
	CONSTRAINT "knowledge_agent_configs_boundaries_check" CHECK (length("knowledge_agent_configs"."boundaries") <= 2000),
	CONSTRAINT "knowledge_agent_configs_insufficient_evidence_check" CHECK (length(btrim("knowledge_agent_configs"."insufficient_evidence_message")) between 1 and 1000),
	CONSTRAINT "knowledge_agent_configs_version_check" CHECK ("knowledge_agent_configs"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "knowledge_agent_configs" ADD CONSTRAINT "knowledge_agent_configs_agent_host_fk" FOREIGN KEY ("agent_id","host_id") REFERENCES "public"."knowledge_agents"("id","host_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_agent_configs" ADD CONSTRAINT "knowledge_agent_configs_tenant_host_fk" FOREIGN KEY ("tenant_id","host_id") REFERENCES "public"."knowledge_hosts"("tenant_id","host_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "knowledge_agent_configs_tenant_host_idx" ON "knowledge_agent_configs" USING btree ("tenant_id","host_id");
