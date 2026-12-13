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

On first start, open <http://localhost:5173>. Ship takes you to `/setup`, which asks for the **setup code** printed in the API's log. From there you create the admin account and can name the workspace, turn on two-factor sign-in, import from Plane and add teammates. An install that already has accounts skips setup; its oldest account becomes the admin.

Whatever serves the web app in production must return `index.html` for `/setup`.

After changing `apps/api/src/db/schema.ts`, run `pnpm --filter @ship/api db:generate` and commit the new file in `apps/api/drizzle/`.

## Self-hosting

`docker-compose.prod.yml` runs everything: Postgres, the API and Caddy, which serves the web app, proxies `/api` and gets an HTTPS certificate for you. Only Caddy's ports are published. You need Docker with Compose v2.

```sh
cp .env.example .env     # set POSTGRES_PASSWORD, TOTP_ENCRYPTION_KEY, PUBLIC_URL and SITE_ADDRESS
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml logs api    # the setup code is printed here on first start
```

Then open `PUBLIC_URL` and follow `/setup`. Every setting is explained in `.env.example`.

- **HTTPS (the usual case):** point a DNS record at the server, open ports 80 and 443, and set `PUBLIC_URL=https://ship.example.com` and `SITE_ADDRESS=ship.example.com`.
- **Behind your own proxy or load balancer:** set `SITE_ADDRESS=:80`, `HTTP_PORT` to a free port, `PUBLIC_URL` to the public https address and `TRUST_PROXY=2`. Make your proxy send `X-Forwarded-For`.
- **Plain HTTP on a trusted network:** set `SITE_ADDRESS=:80` and `SECURE_COOKIES=false`. Browsers refuse secure cookies over HTTP, so sign-in fails without this, and passwords then travel unencrypted.

The API applies pending database migrations each time it starts. Data lives in the `postgres_data` volume and Caddy's certificates in `caddy_data`. Back up the volume and `TOTP_ENCRYPTION_KEY`, for example with `docker compose -f docker-compose.prod.yml exec postgres pg_dump -U ship ship > ship.sql`. To update, `git pull` and run the `up -d --build` command again.

## Webhooks

Ship can post to Discord or any other service when something happens. As an admin, open **Admin → Webhooks** in the account menu, add a URL and tick the events to send. **Test** sends a test message and shows what went wrong if it doesn't arrive.

- **Discord:** in the channel's settings, open **Integrations → Webhooks**, create one and paste its URL. Ship recognises Discord URLs and sends embeds.
- **Anything else** gets one `POST` per event with a JSON body: `id`, `event` (such as `task.moved`), `createdAt`, `actor`, and where they apply `project`, `task`, `intakeItem`, `changes`, `from`, `to`, `people` and `url`. Any 2xx answer counts as delivered.

A webhook covers every project in the workspace, private ones included. Edits are collected for 20 seconds and sent as one event. Failed deliveries are retried up to three times; events still waiting when the API stops or crashes can be lost. URLs are stored encrypted with `TOTP_ENCRYPTION_KEY` and never shown again in full. Links in messages use the first address in `ALLOWED_ORIGINS`.

## Migrating from Plane

Ship can import projects straight from Plane (self-hosted or Cloud):

1. In Plane, open **Profile settings → Personal access tokens** and create a token.
2. In ship, choose it during setup, or open the project menu in the sidebar and choose **Import from Plane…**.
3. Paste your Plane workspace address (for example `https://plane.example.com/my-team`) and the token, pick the projects, and click **Import**.

States become board columns, and work items keep their labels, priority (as urgency), due date, modules, sub-items (as a checklist on the parent) and comments (added to the description). Cycles become labels, and pending intake items are imported too. When registration is closed, only admins can create accounts during an import. People with the same username in ship are invited, and their assignments show once they accept. Pages, views and attachments are not imported. The token is used only for that import and is never stored.
