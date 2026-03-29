# Wallet Service Agent Memory

## Critical: MikroORM v7 Breaking Changes

MikroORM v7 (7.0.x) REMOVED class decorators (`@Entity`, `@Property`, `@PrimaryKey`).
Use `defineEntity` from `@mikro-orm/core` instead:

```typescript
import { defineEntity, InferEntity } from '@mikro-orm/core';
export const WalletOrmEntity = defineEntity({
  name: 'Wallet',
  tableName: 'wallets',
  properties: (p) => ({
    id: p.uuid().primary().defaultRaw('gen_random_uuid()'),
    balanceCents: p.bigint().default(0),  // NOTE: default(0) not default(0n)
    version: p.integer().version(),
    // ...
  }),
});
export type WalletOrmEntityType = InferEntity<typeof WalletOrmEntity>;
```

- `default(0n)` fails — bigint default must be `default(0)` (number)
- `getKnex()` does NOT exist on EntityManager v7 — use `em.nativeUpdate()` instead
- `persistAndFlush()` is GONE — use `em.persist(entity)` + `await em.flush()`
- `InjectEntityManager()` requires a contextName string arg in @mikro-orm/nestjs v7
- Inject `EntityManager` directly from `@mikro-orm/postgresql` in providers/use-cases

## Config: Use `defineConfig` from `@mikro-orm/postgresql`

```typescript
import { defineConfig } from '@mikro-orm/postgresql'
export default defineConfig({ ... })
```

NOT `defineConfig` from `@mikro-orm/core` (causes type incompatibility errors).

## Optimistic Locking Pattern (v7)

Use `em.nativeUpdate()` with version filter. Returns affected rows count.

```typescript
const rows = await em.nativeUpdate(
  WalletOrmEntity,
  { playerId, version: previousVersion } as any,
  { balanceCents, version: newVersion, updatedAt } as any,
);
if (rows === 0) throw new OptimisticLockConflictError(playerId);
```

## EntityManager Injection (NestJS + MikroORM v7)

Do NOT use `@InjectEntityManager()` (requires contextName arg).
Inject `EntityManager` directly as a class token — MikroORM NestJS module provides it:

```typescript
constructor(private readonly em: EntityManager) {}  // from @mikro-orm/postgresql
```

## Wallet Domain Notes

- `Wallet.create()` sets version=0; credit/debit increment to 1+
- New wallet save: `version === 0` → insert; `version > 0` → optimistic update
- `WalletNotFoundError` and `WalletAlreadyExistsError` added to domain errors
- `CreateWalletUseCase` is idempotent — returns existing wallet without error

## Type-Safe `as any` Usage

With MikroORM v7 `defineEntity`, the inferred query types need `as any` casts for
`FilterQuery` due to complex type inference. This is acceptable.

## Build Command

`tsc -p tsconfig.json` — no `bun run build` initially; added it to package.json scripts.

## Files Path Pattern

Entities: `src/infrastructure/persistence/entities/*.orm-entity.ts`
Migrations: `src/infrastructure/persistence/migrations/`
Use cases: `src/application/use-cases/`
Consumers: `src/infrastructure/messaging/consumers/`
Publisher: `src/infrastructure/messaging/wallet-events.publisher.ts`
Auth guard: `src/infrastructure/auth/keycloak-jwt.guard.ts`
Controller: `src/presentation/http/wallet.controller.ts`

## ACK Strategy (CRITICAL)

- ACK ONLY after DB transaction commits
- NACK+requeue on: OptimisticLockConflictError, DB errors (technical failures)
- ACK + publish debit.failed on: InsufficientFundsError (business failure)
- Never NACK on business failures

## Inbox Pattern

```
1. BEGIN TRANSACTION (em.transactional)
2. findOne(ProcessedEventOrmEntity, { messageId })
3. If found → return current balance, let transactional commit, ACK
4. Execute business logic
5. em.create(ProcessedEventOrmEntity, ...) + em.persist()
6. transactional auto-flushes → COMMIT
7. ACK broker
```

## Unit Testing with Bun (CRITICAL)

### `import type` is mandatory for TypeScript interfaces

Bun resolves imports at runtime. TypeScript interfaces have NO runtime representation.
ALWAYS use `import type` for interfaces, or Bun will throw:
  `SyntaxError: Export named 'IWalletRepository' not found in module ...`

Fix in both test files AND source files that import interfaces:
```typescript
// WRONG — fails at runtime in Bun
import { IWalletRepository } from '../../domain/repositories/wallet.repository';

// CORRECT
import type { IWalletRepository } from '../../domain/repositories/wallet.repository';
```

Applied this fix to all use cases and wallet.repository.impl.ts.

### Mocking em.transactional for use case tests

CreditWalletUseCase and DebitWalletUseCase use em.transactional(callback) internally
and construct PrismaWalletRepository(txEm) inside. Mock pattern:

```typescript
const txEm: any = {
  findOne: mock(async (_entity, query) => { /* inbox/wallet lookup */ }),
  nativeUpdate: mock(async () => 1),  // returns affected rows
  create: mock((_entity, data) => data),
  persist: mock(() => undefined),
  flush: mock(async () => undefined),
};
const em: any = {
  transactional: mock(async (cb) => cb(txEm)),
};
// Inject: new CreditWalletUseCase(null as any, em)
```

findOne dispatches on query shape:
- `{ messageId }` → inbox check (return null or existing record)
- `{ playerId }` → wallet ORM lookup (return wallet snapshot object)

### BetPlacedConsumer test strategy

BetPlacedConsumer uses amqplib in onModuleInit() — cannot test as NestJS module.
Extract processing logic to a standalone function and test that directly.
The extracted function mirrors the consumer's internal handler exactly.

### mock.calls syntax in Bun

```typescript
const myMock = mock(async () => undefined);
myMock.mock.calls.length  // number of calls
myMock.mock.calls[0][0]   // first arg of first call
```
