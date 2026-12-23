CREATE TABLE "admin_accounts" (
	"login" text PRIMARY KEY NOT NULL,
	"id" text NOT NULL,
	"tenant" text NOT NULL,
	"role" text NOT NULL,
	"password_hash" text NOT NULL,
	"disabled" boolean DEFAULT false NOT NULL,
	CONSTRAINT "admin_accounts_id_unique" UNIQUE("id"),
	CONSTRAINT "admin_role" CHECK ("admin_accounts"."role" in ('admin','editor','viewer'))
);
--> statement-breakpoint
CREATE TABLE "admin_login_attempts" (
	"bucket" text PRIMARY KEY NOT NULL,
	"attempts" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_sessions" (
	"digest" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_account_id_admin_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."admin_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_attempt_expiry" ON "admin_login_attempts" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "admin_session_expiry" ON "admin_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "admin_session_account" ON "admin_sessions" USING btree ("account_id");