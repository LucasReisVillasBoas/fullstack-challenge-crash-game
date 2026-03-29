# Infra/DevOps Agent Memory

## Project Overview
- Root: `/Users/lucasreis/Documents/projects/fullstack-challenge`
- Services: postgres, rabbitmq, keycloak, kong, games (4001), wallets (4002)
- ORM: MikroORM 7 (NOT Prisma) with PostgreSQL driver, migration cmd: `mikro-orm migration:up`
- Runtime: Bun 1.3.x (`oven/bun:1-alpine`)
- Config files: `mikro-orm.config.ts` at each service root

## Known Bugs & Fixes

### Bun 1.3.x + MikroORM: fs.glob withFileTypes bug
- **Symptom**: `bun run migration:up` crashes with `TypeError: fs.glob does not support options.withFileTypes yet`
- **Root cause**: MikroORM's `@mikro-orm/core/utils/fs-utils.js` calls `nodeGlobSync(..., {withFileTypes:true})` which is broken in Bun's `fs` module
- **Fix**: Install `tinyglobby` in the Dockerfile — MikroORM detects it and uses it instead of `fs.globSync`
  ```dockerfile
  RUN bun install
  RUN bun add tinyglobby
  ```
- **Why not node**: The `mikro-orm.config.ts` is TypeScript; Node can't execute it directly. Keep `bun run migration:up`.
- See: `debugging.md` for full diagnosis

### Frontend Docker build: COPY . . fails with "cannot replace directory with file"
- **Symptom**: `docker compose up --build` fails on frontend with `cannot replace to directory .../node_modules/@tailwindcss/vite with file`
- **Root cause**: The `frontend/` directory has a local `node_modules` (and `dist`) folder. Without a `.dockerignore`, Docker sends these to the build context and the `COPY . .` step in the `build` stage tries to overwrite the cached `node_modules` with a host file entry — a BuildKit cache mount collision
- **Fix**: Create `/Users/lucasreis/Documents/projects/fullstack-challenge/frontend/.dockerignore` with:
  ```
  node_modules
  dist
  .git
  ```
- **Prevention**: Any service directory with local `node_modules` or `dist` MUST have a `.dockerignore` file

### Kong 3.9.1: ws/wss protocols not valid in declarative config
- **Symptom**: Kong exits with `expected one of: grpc, grpcs, http, https, tcp, tls, tls_passthrough, udp`
- **Root cause**: `kong.yml` had `ws` and `wss` in `protocols` list — these are not valid Kong protocol values
- **Fix**: Remove `ws`/`wss` from route protocols. Kong handles WebSocket upgrades transparently over HTTP.

## Actual Project Specifics (differ from system prompt defaults)

| Property | System Prompt Default | Actual Project |
|---|---|---|
| Postgres image | postgres:16-alpine | postgres:18.3-alpine |
| Postgres user | crash/crash | postgres/postgres |
| Postgres port | 5432 | 5434 (host), 5432 (container) |
| DB users | single `crash` user | `game_user`/`game_pass` and `wallet_user`/`wallet_pass` |
| RabbitMQ image | 3.13-management-alpine | 4.2.4-management-alpine |
| Keycloak image | 26.0.0 | 26.5.5 |
| ORM | Prisma | MikroORM 7 |
| Migration cmd | `bunx prisma migrate deploy` | `bun run migration:up` (= `mikro-orm migration:up`) |
| DB_URL env var | `DATABASE_URL` | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` |
| Keycloak healthcheck | curl port 8080 | tcp port 9000 (`KC_HEALTH_ENABLED=true`) |
| games/wallets depend on keycloak | yes | NO (only postgres + rabbitmq) |
| Kong depends on | postgres | games + wallets (service_healthy) |

## Dockerfile Pattern (games & wallets)
```dockerfile
FROM oven/bun:1-alpine
RUN apk add --no-cache curl
WORKDIR /app
COPY package.json bun.lockb* ./
RUN bun install
RUN bun add tinyglobby
COPY . .
EXPOSE 4001  # or 4002
CMD ["sh", "-c", "bun run migration:up && bun run src/main.ts"]
```
- `curl` needed for healthcheck
- `tinyglobby` needed to work around Bun's `fs.glob` bug

## Kong kong.yml
- Location: `docker/kong/kong.yml`
- Two services: `games-service` (http://games:4001) and `wallets-service` (http://wallets:4002)
- Single route per service (no ws/wss protocols)
- Global CORS plugin

## Keycloak
- Realm: `crash-game`, Client: `crash-game-client` (public, direct access grants)
- Test user: `player` / `player123`
- Health port: 9000 (management), not 8080
