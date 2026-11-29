ALTER TABLE "tasks" ALTER COLUMN "urgency" SET DEFAULT 'low';--> statement-breakpoint
UPDATE "tasks" SET "urgency" = 'low' WHERE "urgency" NOT IN ('low', 'medium', 'high', 'urgent');
