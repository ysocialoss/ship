# Ship

Ship is a planner.

## Development

Use Node.js 22.18 or later and pnpm 12.18.0. From the repository root, run:

```sh
pnpm install
docker compose up -d
cp apps/api/.env.example apps/api/.env   # then fill in TOTP_ENCRYPTION_KEY
pnpm --filter @ship/api db:migrate
pnpm dev
```

After changing `apps/api/src/db/schema.ts`, run `pnpm --filter @ship/api db:generate` and commit the new file in `apps/api/drizzle/`.
## Migrating from Plane

Ship can import projects straight from Plane (self-hosted or Cloud):

1. In Plane, open **Profile settings → Personal access tokens** and create a token.
2. In ship, open the project menu in the sidebar and choose **Import from Plane…**.
3. Paste your Plane workspace address (for example `https://plane.example.com/my-team`) and the token, pick the projects, and click **Import**.

States become board columns, and work items keep their labels, priority (as urgency), due date, modules, sub-items (as a checklist on the parent) and comments (added to the description). Cycles become labels, and pending intake items are imported too. People with the same username in ship are invited, and their assignments show once they accept. Pages, views and attachments are not imported. The token is used only for that import and is never stored.
