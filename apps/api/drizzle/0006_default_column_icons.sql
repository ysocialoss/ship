-- Columns that still carry a built-in name and have no icon get the matching default.
UPDATE "board_columns" SET "icon" = CASE "title"
	WHEN 'Backlog' THEN 'inbox'
	WHEN 'To do' THEN 'circle'
	WHEN 'In progress' THEN 'time'
	WHEN 'In review' THEN 'eye-open'
	WHEN 'Done' THEN 'tick-circle'
END
WHERE "icon" IS NULL AND "title" IN ('Backlog', 'To do', 'In progress', 'In review', 'Done');
