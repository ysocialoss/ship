CREATE TABLE "instance_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"workspace_name" text DEFAULT 'Ship' NOT NULL,
	"registration_open" boolean DEFAULT false NOT NULL,
	"setup_step" text DEFAULT 'workspace' NOT NULL,
	"setup_completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "is_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Installs that already have accounts skip setup and keep registration as it was.
INSERT INTO "instance_settings" ("id", "registration_open", "setup_completed_at")
SELECT 1, EXISTS (SELECT 1 FROM "users"), CASE WHEN EXISTS (SELECT 1 FROM "users") THEN now() END;--> statement-breakpoint
UPDATE "users" SET "is_admin" = true WHERE "id" = (
  SELECT "id" FROM "users" ORDER BY "must_change_password", "created_at" LIMIT 1
);
