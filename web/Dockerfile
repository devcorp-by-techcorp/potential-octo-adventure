# Build from the repository root: docker build -f web/Dockerfile .
FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS build
WORKDIR /app
RUN npm install --global pnpm@10.34.3
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY patches patches
COPY packages/tokens/package.json packages/tokens/package.json
COPY web/package.json web/package.json
RUN pnpm install --frozen-lockfile --prod=false
COPY packages/tokens packages/tokens
COPY web web
# Only public configuration belongs in VITE_* variables. Same-origin by default.
ARG VITE_BACKEND_URL=""
ENV VITE_BACKEND_URL=$VITE_BACKEND_URL
RUN pnpm build

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
ENV PORT=8080
COPY web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/web/build /srv
EXPOSE 8080
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
