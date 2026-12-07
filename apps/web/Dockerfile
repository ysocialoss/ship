# Build context is the repository root:  docker build -f apps/web/Dockerfile .
# Produces a Caddy image that serves the web app and proxies /api to the API container.
ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-alpine AS build
RUN npm install -g pnpm@12.18.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @ship/web...
COPY apps/web apps/web
RUN pnpm --filter @ship/web build

FROM caddy:2-alpine
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
