FROM node:24.15-alpine AS base
RUN npm install -g pnpm@10.14.0

FROM base AS builder
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --filter relay...
RUN pnpm --filter relay build

FROM node:24.15-alpine AS runner
# git + git-lfs: the share site will clone/pull the vault (next step).
RUN apk add --no-cache git git-lfs
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
ENV DATA_DIR=/data
# esbuild bundles every dependency into a single file: no node_modules at runtime.
COPY --from=builder --chown=node:node /app/relay/dist ./dist
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8787
CMD ["node", "dist/server.js"]
