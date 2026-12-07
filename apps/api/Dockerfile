# Build context is the repository root:  docker build -f apps/api/Dockerfile .
ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-alpine AS base
RUN npm install -g pnpm@12.18.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter @ship/api...
COPY apps/api apps/api
RUN pnpm --filter @ship/api build

FROM base AS deps
RUN pnpm install --frozen-lockfile --prod --filter @ship/api...

FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production PORT=3000
WORKDIR /repo/apps/api
COPY --from=deps --chown=node:node /repo/node_modules /repo/node_modules
COPY --from=deps --chown=node:node /repo/apps/api/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/apps/api/dist ./dist
COPY --from=build --chown=node:node /repo/apps/api/drizzle ./drizzle
COPY --chown=node:node apps/api/package.json ./
USER node
EXPOSE 3000
# Apply pending migrations, then start. `exec` lets the server receive SIGTERM.
CMD ["sh", "-c", "node dist/src/db/migrate.js && exec node dist/main.js"]
