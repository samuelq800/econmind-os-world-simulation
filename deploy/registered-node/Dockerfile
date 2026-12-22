# Build using the immutable archive from context.sh.
FROM node:24.20.0-bookworm-slim@sha256:ba849c60be29959425b8734d57b8b4b7d56f98edd9504c9af091d5281095a71e AS node-base
WORKDIR /app

FROM node-base AS manifests
RUN npm install --global --no-audit --no-fund pnpm@12.3.4
COPY .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY scripts/verify-toolchain.mjs scripts/
COPY packages/core/package.json packages/core/
COPY packages/testkit/package.json packages/testkit/
COPY apps/world-web/package.json apps/world-web/
COPY apps/world-worker/package.json apps/world-worker/
COPY apps/world-api/package.json apps/world-api/

FROM manifests AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN mkdir /runtime-sources \
 && xargs -d '\n' cp -r --parents --target-directory=/runtime-sources -- < deploy/registered-node/sources.txt
RUN pnpm --filter @econmind/core build \
 && pnpm --filter @econmind/world-worker build \
 && pnpm --filter @econmind/world-api build

FROM manifests AS production-deps
RUN pnpm --filter @econmind/world-api... install --prod --frozen-lockfile

FROM node-base AS runtime
ARG WORLD_REVISION
ARG COMPANION_REVISION
RUN printf '%s\n' "$WORLD_REVISION" | grep -Ex '[0-9a-f]{40}' \
 && printf '%s\n' "$COMPANION_REVISION" | grep -Ex '[0-9a-f]{40}'
LABEL org.opencontainers.image.revision=$WORLD_REVISION \
      io.econmind.companion.revision=$COMPANION_REVISION
ENV NODE_ENV=production \
    ECONMIND_REGISTERED_NODE_REVISION=$WORLD_REVISION
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=production-deps /app/apps/world-api ./apps/world-api
COPY --from=production-deps /app/apps/world-worker ./apps/world-worker
COPY --from=production-deps /app/packages/core ./packages/core
COPY --from=build /app/apps/world-api/dist ./apps/world-api/dist
COPY --from=build /app/apps/world-worker/dist ./apps/world-worker/dist
COPY --from=build /app/packages/core/dist ./packages/core/dist
COPY --from=build /runtime-sources/ ./
USER node
EXPOSE 4101
STOPSIGNAL SIGTERM
ENTRYPOINT ["node", "apps/world-api/dist/registered-main.js"]
CMD ["/run/econmind/node.json"]
