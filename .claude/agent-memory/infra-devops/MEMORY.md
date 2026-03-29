# Infra/DevOps Agent Memory

## Project: Crash Game — fullstack-challenge

### Service Architecture
- **postgres**: postgres:18.3-alpine — POSTGRES_USER=postgres / POSTGRES_PASSWORD=postgres / POSTGRES_DB=postgres
  - Dedicated DB users: game_user:game_pass (games DB), wallet_user:wallet_pass (wallets DB)
  - Init script: /docker-entrypoint-initdb.d/init.sh creates both users and databases
- **rabbitmq**: rabbitmq:4.2.4-management-alpine — user: crash / pass: crash
- **keycloak**: quay.io/keycloak/keycloak:26.5.5 — KEYCLOAK_ADMIN=admin, KEYCLOAK_ADMIN_PASSWORD=admin
  - Uses `KC_HEALTH_ENABLED: "true"` + healthcheck via /dev/tcp on management port 9000 — start_period: 90s
  - Health endpoint: port 9000 (NOT 8080) — management interface listens on 9000 in 26.x
  - Container has NO curl, NO wget — healthcheck MUST use bash /dev/tcp + printf + grep
  - Confirmed working healthcheck: `exec 3<>/dev/tcp/localhost/9000 && printf 'GET /health/ready HTTP/1.0\r\nHost: localhost\r\n\r\n' >&3 && timeout 3 cat <&3 | grep -q 'UP'`
  - Response JSON uses spaces: `"status": "UP"` — grep for just 'UP' not '"status":"UP"'
  - Port 9000 is NOT exposed to the host (not needed — healthcheck runs inside container)
  - Realm: crash-game, Client: crash-game-client (public, directAccessGrantsEnabled)
  - Test user: player / player123
- **games**: port 4001, build ./services/games — uses game_user:game_pass
- **wallets**: port 4002, build ./services/wallets — uses wallet_user:wallet_pass
- **kong**: kong:3.9.1 DB-less, port 8000/8001 — config at /kong/declarative/kong.yml

### Startup Order (depends_on with condition: service_healthy)
postgres → rabbitmq → keycloak → (games + wallets in parallel) → kong → [frontend commented out]

### Key Decisions
- Services use inline `environment:` block in docker-compose.yml, NOT `env_file` — because .env files are git-ignored and excluded by .dockerignore, so env_file breaks Docker builds
- Keycloak 26.x accepts both KEYCLOAK_ADMIN (legacy) and KC_BOOTSTRAP_ADMIN_USERNAME — use KEYCLOAK_ADMIN for consistency
- Kong depends on games+wallets being healthy (not just postgres+rabbitmq)
- Dockerfiles do NOT use --frozen-lockfile because bun.lockb does not exist in services
- Frontend is commented out (not yet scaffolded)

### File Paths
- `/docker/postgres/init-databases.sh` — creates game_user, wallet_user, games db, wallets db
- `/docker/kong/kong.yml` — strip_path: false, includes WebSocket route for games
- `/docker/keycloak/realm-export.json` — realm crash-game with crash-game-client and player user
- `/services/games/Dockerfile` — oven/bun:1-alpine, EXPOSE 4001, CMD: sh -c "bun run migration:up && bun run src/main.ts"
- `/services/wallets/Dockerfile` — oven/bun:1-alpine, EXPOSE 4002, CMD: sh -c "bun run migration:up && bun run src/main.ts"
- `/services/games/mikro-orm.config.ts` — MikroORM config, reads DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD env vars
- `/services/wallets/mikro-orm.config.ts` — same pattern, defaults wallets/wallet_user/wallet_pass
- `/docker/scripts/seed.sh` — polls health endpoints, fetches Keycloak token for player user, POSTs to /wallets

### MikroORM Migration Pattern
- Entity path convention: `src/infrastructure/persistence/entities/**/*.entity.ts`
- Migration path convention: `src/infrastructure/persistence/migrations/`
- Config file: `mikro-orm.config.ts` at service root (auto-discovered by mikro-orm CLI)
- Scripts in service package.json: migration:create / migration:up / migration:down
- `discovery.warnWhenNoEntities: false` — prevents startup crash when no entities exist yet
- DB env vars expected by services: DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD (NOT DATABASE_URL)
  - FIXED (2026-03-26): docker-compose.yml now passes individual DB_* env vars instead of DATABASE_URL
  - games service: DB_HOST=postgres, DB_PORT=5432, DB_NAME=games, DB_USER=game_user, DB_PASSWORD=game_pass
  - wallets service: DB_HOST=postgres, DB_PORT=5432, DB_NAME=wallets, DB_USER=wallet_user, DB_PASSWORD=wallet_pass

### Host Port Conflicts (developer machine)
- Port 5432 is occupied by `financeiro-postgres` (another project) — postgres remapped to 5434:5432
- Port 5433 is occupied by `infinity-check-api-postgres-1` — already taken
- Internal container-to-container communication always uses 5432 — host port remap is transparent to services
- Current postgres host port: **5434**

### Root package.json scripts
- docker:up → `docker compose up --build -d && sh docker/scripts/seed.sh`
- docker:down → `docker compose down`
- docker:prune → `docker compose down -v --rmi all --remove-orphans`
- docker:logs → `docker compose logs -f`
- Seed runs automatically after docker:up — polls /health endpoints then creates player wallet via API
