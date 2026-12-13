# syntax=docker/dockerfile:1.7
FROM node:24-bookworm-slim AS build
ARG BUILD_REVISION=local
ENV VITE_BUILD_REVISION=$BUILD_REVISION
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/decision-engine/package.json packages/decision-engine/package.json
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim AS api
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=build /app/packages/db/package.json ./packages/db/package.json
COPY --from=build /app/packages/db/dist ./packages/db/dist
COPY --from=build /app/packages/db/migrations ./packages/db/migrations
COPY --from=build /app/fixtures ./fixtures
COPY --from=build /app/scripts/grant-access-admin.mjs ./scripts/grant-access-admin.mjs
COPY --from=build /app/packages/decision-engine/package.json ./packages/decision-engine/package.json
COPY --from=build /app/packages/decision-engine/dist ./packages/decision-engine/dist
COPY docker/api-entrypoint.sh /usr/local/bin/api-entrypoint
RUN chmod +x /usr/local/bin/api-entrypoint && chown -R node:node /app
USER node
EXPOSE 3002
ENTRYPOINT ["/usr/local/bin/api-entrypoint"]
CMD ["node", "/app/apps/api/dist/server.js"]

FROM nginx:1.29-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/nginx-web.conf /etc/nginx/eat-web.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
