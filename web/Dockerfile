# Build from the repository root: docker build -f web/Dockerfile .
FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS build
WORKDIR /app
RUN npm install --global pnpm@10.34.3
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY patches patches
COPY packages/tokens/package.json packages/tokens/package.json
COPY web/package.json web/package.json
COPY apps/mobile/package.json apps/mobile/package.json
RUN pnpm install --frozen-lockfile --prod=false
COPY packages/tokens packages/tokens
COPY web web
# Only public configuration belongs in VITE_* variables. Same-origin by default.
ARG VITE_BACKEND_URL=""
ENV VITE_BACKEND_URL=$VITE_BACKEND_URL
RUN pnpm build
# The Studio Suite app, for the browser, at /app on the same origin (cookies and /api are shared).
COPY apps/mobile apps/mobile
RUN cd apps/mobile && APP_BASE_PATH=/app EXPO_PUBLIC_API_URL= EXPO_NO_TELEMETRY=1 \
    npx expo export --platform web --output-dir /app/app-build

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
ENV PORT=8080
COPY web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/web/build /srv
COPY --from=build /app/app-build /srv/app
EXPOSE 8080
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
