# Game Service Agent Memory

## Key Architecture: Use Cases Use EntityManager Directly

The use cases (`PlaceBetUseCase`, `CashOutUseCase`, `CrashRoundUseCase`, `StartRoundUseCase`)
depend on MikroORM's `EntityManager` directly — NOT on repository interfaces for writes.
They use `em.transactional()`, `em.create()`, `em.findOne()`, and `em.assign()`.

Repositories (`PrismaRoundRepository`, `PrismaBetRepository`) are used only for reads.

## Unit Test Mocking Pattern

To mock the EntityManager in unit tests, the `transactional` mock MUST execute its callback:
```typescript
const em = {
  transactional: mock(async (cb) => { await cb(em); }),
  create: mock((_entity, data) => { /* capture outbox calls */ }),
  findOne: mock(async () => fakeOrmEntity),
  assign: mock(() => undefined),
};
```
Without calling the callback, outbox assertions will always fail.

## Detecting Outbox Calls

Outbox entries in `em.create()` always have an `eventType` field.
Round/Bet ORM entities do NOT. Use this to distinguish them in mocks:
```typescript
create: mock((_entity, data) => {
  if (data?.eventType) outboxCalls.push(data);
})
```

## Duplicate Bet Check

`PlaceBetUseCase` does NOT call `betRepo.findByRoundAndPlayer()` to check duplicates.
The duplicate check is delegated to `round.placeBet()` via `Round._playerBetMap`.
To test duplicate bet errors, reconstitute a Round that already has the player's bet
in its playerBetMap using `round.placeBet('existing-bet-id', playerId, amount)`.

## CrashRoundUseCase: Dual Repository Calls

`CrashRoundUseCase.execute()` calls BOTH:
1. `roundRepository.findRawById(roundId)` — to get the raw ORM row with serverSeed
2. `roundRepository.findById(roundId)` — to get the domain Round aggregate

Both must be mocked. If `findRawById` returns null, it throws before `findById` is called.

## Round.reconstitute for CRASHED State in Tests

To create a Round in CRASHED state without going through `round.crash()` (which requires
a real `CrashPoint`), use `Round.reconstitute()` with a manually built snapshot:
```typescript
const snapshot = round.toSnapshot();
snapshot.state = 'CRASHED' as any;
return Round.reconstitute(snapshot, new Map());
```

## Domain Value Object Bounds

- `BetAmount`: min = 100n cents, max = 100_000n cents
- `Multiplier`: min = 1.00 (inclusive)
- `CrashPoint` wraps a `Multiplier`

## Import Paths

- Domain errors: `../../domain/errors/game.errors`
- Round entity: `../../domain/round/round.entity`
- Bet entity: `../../domain/bet/bet.entity`
- BetAmount VO: `../../domain/value-objects/bet-amount.vo`
- Multiplier VO: `../../domain/value-objects/multiplier.vo`
- CrashPoint VO: `../../domain/value-objects/crash-point.vo`
- ProvablyFairService: `../../domain/provably-fair/provably-fair.service`

## Test Runner

Uses `bun test` (bun:test). Run with:
```bash
cd services/games && bun test tests/unit
```
No Jest, no Vitest. Import from `bun:test` only.

## amountCents / payoutCents Serialization

Always serialized as strings in JSON (Outbox payload, REST, WebSocket).
In domain, always bigint. In ORM entities, stored as bigint.
