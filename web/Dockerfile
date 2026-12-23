# Build from the repository root: docker build -f web/Dockerfile .
FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS build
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

FROM caddy:2.10.2-alpine@sha256:4c6e91c6ed0e2fa03efd5b44747b625fec79bc9cd06ac5235a779726618e530d
ENV PORT=8080
COPY web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/web/build /srv
EXPOSE 8080
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
