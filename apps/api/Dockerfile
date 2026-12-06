# syntax=docker/dockerfile:1.7
FROM node:22-bookworm-slim AS base
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /repo

FROM base AS build
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm install --frozen-lockfile --filter @srp/api... \
 && pnpm --filter @srp/db exec prisma generate \
 && pnpm --filter @srp/db build && pnpm --filter @srp/contracts build && pnpm --filter @srp/scoring build \
 && pnpm --filter @srp/api build

FROM base AS runtime
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo /repo
RUN sed -i "s/\r$//" apps/api/docker-entrypoint.sh && chmod +x apps/api/docker-entrypoint.sh && useradd --system --uid 10001 app && chown -R app /repo
USER app
EXPOSE 4000
ENTRYPOINT ["apps/api/docker-entrypoint.sh"]
