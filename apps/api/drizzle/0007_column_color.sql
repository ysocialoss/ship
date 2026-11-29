ALTER TABLE "board_columns" ADD COLUMN "color" text DEFAULT 'gray' NOT NULL;--> statement-breakpoint
UPDATE "board_columns" SET "color" = CASE "intent"
	WHEN 'primary' THEN 'blue'
	WHEN 'success' THEN 'green'
	WHEN 'warning' THEN 'orange'
	WHEN 'danger' THEN 'red'
	ELSE 'gray'
END;--> statement-breakpoint
ALTER TABLE "board_columns" DROP COLUMN "intent";--> statement-breakpoint
DROP TYPE "public"."column_intent";
