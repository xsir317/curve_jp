FROM node:24-bookworm-slim AS base
WORKDIR /app

FROM base AS build-dependencies
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM build-dependencies AS build
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
ARG CURVE_REQUIRE_N5_PACKAGE=0
COPY next.config.mjs postcss.config.mjs tsconfig.json ./
COPY content ./content
COPY src ./src
RUN if [ "$CURVE_REQUIRE_N5_PACKAGE" = 1 ] || [ -e content/n5-reviewed ]; then \
      node src/content/n5-audio-package.ts content/n5-reviewed || exit 1; \
    fi \
    && npm run build && rm -rf .next/cache

FROM base AS production-dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    CURVE_DB_PATH=/app-data/curve.sqlite \
    CURVE_SECURE_COOKIES=1 \
    CURVE_CONTENT_SCOPE=published
RUN install -d -m 0750 -o node -g node /app-data
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/next.config.mjs ./
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build /app/content ./content
COPY --from=build /app/src ./src
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]
