CREATE TABLE "keyword_target_exclusions" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"pattern" text NOT NULL,
	"mode" text NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "keyword_targets" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"keyword" text NOT NULL,
	"location_code" integer NOT NULL,
	"language_code" text NOT NULL,
	"target_url" text NOT NULL,
	"target_key" text NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"notes" text,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	"updated_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_checkpoint_pages" (
	"checkpoint_id" text NOT NULL,
	"target_key" text NOT NULL,
	"url" text NOT NULL,
	CONSTRAINT "project_checkpoint_pages_checkpoint_id_target_key_pk" PRIMARY KEY("checkpoint_id","target_key")
);
--> statement-breakpoint
CREATE TABLE "project_checkpoints" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"date" text NOT NULL,
	"label" text NOT NULL,
	"notes" text,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "keyword_target_exclusions" ADD CONSTRAINT "keyword_target_exclusions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keyword_targets" ADD CONSTRAINT "keyword_targets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_checkpoint_pages" ADD CONSTRAINT "project_checkpoint_pages_checkpoint_id_project_checkpoints_id_fk" FOREIGN KEY ("checkpoint_id") REFERENCES "public"."project_checkpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_checkpoints" ADD CONSTRAINT "project_checkpoints_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "keyword_target_exclusions_project_mode_pattern_idx" ON "keyword_target_exclusions" USING btree ("project_id","mode","pattern");--> statement-breakpoint
CREATE UNIQUE INDEX "keyword_targets_project_keyword_market_idx" ON "keyword_targets" USING btree ("project_id","keyword","location_code","language_code");--> statement-breakpoint
CREATE INDEX "keyword_targets_project_target_key_idx" ON "keyword_targets" USING btree ("project_id","target_key");--> statement-breakpoint
CREATE INDEX "project_checkpoints_project_date_idx" ON "project_checkpoints" USING btree ("project_id","date");