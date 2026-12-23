# Deployable read-only Loomwork board (ADR-0009). Build from the repository root:
#   docker build -f packages/web/Dockerfile -t loomwork-board .
# Run:  docker run -p 8080:8080 -e LOOMWORK_BOARD_SECRET=... -e LOOMWORK_BOARD_VIEWERS=... \
#         loomwork-board --source https://github.com/<owner>/<repo>.git

FROM node:22-slim AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm --filter loomwork run build

FROM node:22-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /repo/packages/cli/dist/loomwork.mjs /usr/local/lib/loomwork/loomwork.mjs
RUN printf '#!/bin/sh\nexec node /usr/local/lib/loomwork/loomwork.mjs "$@"\n' > /usr/local/bin/loomwork \
 && chmod +x /usr/local/bin/loomwork \
 && useradd --create-home --uid 10001 board \
 && mkdir -p /var/cache/loomwork-board \
 && chown board /var/cache/loomwork-board
USER board
ENV NODE_ENV=production
EXPOSE 8080
VOLUME ["/var/cache/loomwork-board"]
ENTRYPOINT ["loomwork", "board", "--serve", "--cache-dir", "/var/cache/loomwork-board"]
