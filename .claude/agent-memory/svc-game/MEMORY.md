# Games Service — Agent Memory

## Key Patterns Established

### MikroORM v7 defineEntity Fluent API
- Use `p.bigint()` for bigint columns (NOT `p.property({ type: new BigIntType() })`)
- Use `p.json<T>()` for JSONB columns (NOT `p.property({ type: new JsonType() })`)
- When calling `em.findOne/find/create/assign` with defineEntity schemas, cast entity schema `as any` and filter/options `as any` — this matches the wallet service pattern
- Entity type accessed via `InferEntity<typeof EntitySchema>` — e.g., `BetOrmEntityType`

### Repository `as any` Pattern (matches wallet service)
```typescript
const orm = await this.em.findOne(BetOrmEntity as any, { id } as any);
this.em.create(BetOrmEntity as any, data as any);
this.em.assign(existing as any, partial as any);
```

### bigint in BetOrmEntity
- `p.bigint()` returns the MikroORM bigint type
- When reading from DB, cast: `BigInt(orm.amountCents as unknown as string)`
- When writing to DB: pass bigint value directly; MikroORM handles serialization

### Outbox Pattern
- Every domain event → outbox row in SAME transaction as entity mutation
- Use `txEm.create(OutboxOrmEntity as any, {...} as any)` inside `em.transactional()`
- OutboxPublisherService polls every 500ms, publishes to RabbitMQ exchange `crash-game` (topic)
- Exchange routing keys = eventType (e.g., `bet.placed`, `round.crashed`)

### Entity File Naming Convention
- ORM entities: `*.orm-entity.ts` in `src/infrastructure/persistence/entities/`
- MikroORM config points to: `src/infrastructure/persistence/entities/**/*.entity.ts` (note: NOT `*.orm-entity.ts`)
- **IMPORTANT**: Update mikro-orm.config.ts `entitiesTs` glob or name files `*.entity.ts`

### Import Paths
- Domain errors: `../../domain/errors/game.errors`
- Domain entities: `../../domain/round/round.entity`, `../../domain/bet/bet.entity`
- Domain VOs: `../../domain/value-objects/bet-amount.vo`, `multiplier.vo`, `crash-point.vo`
- Domain services: `../../domain/provably-fair/provably-fair.service`
- Domain repositories (interfaces): `../../domain/repositories/round.repository`, `bet.repository`

### Environment Variables
- `PORT` — HTTP port (default: 4001)
- `BETTING_WINDOW_MS` — betting window duration (default: 10000)
- `RABBITMQ_URL` — RabbitMQ connection string (default: amqp://guest:guest@localhost:5672)
- `KEYCLOAK_URL` — Keycloak base URL (default: http://localhost:8080)
- `KEYCLOAK_REALM` — Keycloak realm (default: crash-game)
- `DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD` — PostgreSQL connection

### RabbitMQ Exchange
- Exchange name: `crash-game`, type: `topic`
- Queues consumed: `game.balance-debited`, `game.debit-failed`
- Routing keys published: `bet.placed`, `bet.cashed_out`, `round.betting_started`, `round.running`, `round.crashed`

### mikro-orm.config.ts — Entity Discovery Issue
- Config uses glob `src/infrastructure/persistence/entities/**/*.entity.ts`
- But entity files are named `*.orm-entity.ts`
- Either rename files to `*.entity.ts` OR update config glob to match `*.orm-entity.ts`

### Key Files Created
- `src/infrastructure/persistence/entities/round.orm-entity.ts`
- `src/infrastructure/persistence/entities/bet.orm-entity.ts`
- `src/infrastructure/persistence/entities/outbox.orm-entity.ts`
- `src/infrastructure/persistence/round.mapper.ts`
- `src/infrastructure/persistence/bet.mapper.ts`
- `src/infrastructure/persistence/round.repository.impl.ts`
- `src/infrastructure/persistence/bet.repository.impl.ts`
- `src/infrastructure/persistence/outbox.repository.ts`
- `src/infrastructure/persistence/migrations/Migration20240101000000.ts`
- `src/infrastructure/messaging/outbox-publisher.service.ts`
- `src/infrastructure/messaging/consumers/balance-debited.consumer.ts`
- `src/infrastructure/messaging/consumers/debit-failed.consumer.ts`
- `src/infrastructure/auth/keycloak-jwt.guard.ts`
- `src/application/services/round-state.service.ts`
- `src/application/services/game-engine.service.ts`
- `src/application/use-cases/start-round.use-case.ts`
- `src/application/use-cases/place-bet.use-case.ts`
- `src/application/use-cases/cash-out.use-case.ts`
- `src/application/use-cases/crash-round.use-case.ts`
- `src/presentation/websocket/game.gateway.ts`
- `src/presentation/http/game.controller.ts`
- `src/presentation/filters/domain-exception.filter.ts`
- `src/game.module.ts`

### Critical Bug Fixes Applied (E2E Testing Session)

#### Bug 1: CrashRoundUseCase — MikroORM Global Context Error
- Symptom: `ValidationError: Using global EntityManager instance methods...disallowed`
- Root cause: `CrashRoundUseCase` called `roundRepository.findRawById()` using global EM outside request scope
- Fix: Use `em.fork()` at start of `execute()`, do ALL reads inside `em.transactional()`
- Rule: Any use case called from background loop MUST fork: `const em = this.em.fork()`

#### Bug 2: Wallet Consumers — Missing RabbitMQ Exchange Binding
- Symptom: Wallet debits never happened after bet placement
- Root cause: Consumers called `assertQueue` but never bound queue to `crash-game` exchange
- Fix: Added `assertExchange('crash-game','topic',{durable:true})` + `bindQueue(QUEUE,'crash-game',routingKey)`
- Keys: `bet.placed`→`wallet.bet-placed`, `bet.cashed_out`→`wallet.bet-cashedout`, `round.crashed`→`wallet.round-crashed`

### HTTP Status Code Mapping (DomainExceptionFilter)
- `InvalidBetAmountError` → **422** (NOT 400!)
- `RoundNotAcceptingBetsError`, `BetAlreadyExistsError`, `BetAlreadySettledError` → **409**
- No JWT → **401**

### Cashout Response Shape
- `{ betId: string, multiplier: number, payoutCents: string }` — multiplier is a NUMBER not string

### E2E Test Users Created
- `player` (27dc944e) — original, 100000 cents
- `player2` (249afa1c) — for bet-cashout tests, seeded 100000 cents
- `player3` (51323f98) — for bet-crash tests, seeded 100000 cents
- Keycloak: requires firstName, lastName, email, emailVerified=true, requiredActions=[]

### E2E Test Files Created
- `tests/e2e/helpers/auth.helper.ts`
- `tests/e2e/bet-cashout.e2e.spec.ts` (player2, bet→cashout→balance)
- `tests/e2e/bet-crash.e2e.spec.ts` (player3, bet→crash→LOST)
- `tests/e2e/validation.e2e.spec.ts` (player, error scenarios 422/409/401)
