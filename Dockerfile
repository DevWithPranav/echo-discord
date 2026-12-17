# syntax=docker/dockerfile:1

ARG NODE_VERSION=24

# ─── Stage 1: production dependencies + the selected database driver ───
FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app

# Build tools, only used if a native driver (better-sqlite3) has no prebuilt binary.
# They stay in this stage and never reach the final image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# Install only the driver for the database in config/database.yml.
# Override with --build-arg DB_DRIVER=mysql (comma-separate for several).
COPY config ./config
COPY src/database/config.js src/database/drivers.js src/database/errors.js ./src/database/
COPY src/setup/installDriver.js ./src/setup/
ARG DB_DRIVER=""
RUN node src/setup/installDriver.js "$DB_DRIVER"


# ─── Stage 2: runtime ───
FROM node:${NODE_VERSION}-bookworm-slim

# tini forwards stop signals to the shard manager *and* its shard processes (-g).
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node config ./config
COPY --chown=node:node src ./src

# logs/ (winston) and data/ (SQLite) are mounted as volumes by docker-compose.yml.
RUN mkdir -p logs data && chown node:node logs data

USER node

# Healthy once every shard is connected to Discord (health endpoint in config/bot.yml).
# start-period gives the shards time to log in; large bots may need more.
HEALTHCHECK --interval=30s --timeout=10s --start-period=120s --retries=3 \
  CMD ["node", "src/healthcheck.js"]

ENTRYPOINT ["tini", "-g", "--"]
CMD ["node", "src/shard.js"]
