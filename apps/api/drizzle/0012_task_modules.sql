CREATE TABLE "task_modules" (
	"task_id" uuid NOT NULL,
	"module_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_modules_task_id_module_id_pk" PRIMARY KEY("task_id","module_id")
);
--> statement-breakpoint
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_module_id_modules_id_fk";
--> statement-breakpoint
ALTER TABLE "task_modules" ADD CONSTRAINT "task_modules_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_modules" ADD CONSTRAINT "task_modules_module_id_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."modules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_modules_module_id_idx" ON "task_modules" USING btree ("module_id");--> statement-breakpoint
INSERT INTO "task_modules" ("task_id", "module_id") SELECT "id", "module_id" FROM "tasks" WHERE "module_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" DROP COLUMN "module_id";