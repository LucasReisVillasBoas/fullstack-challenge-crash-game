# Domain Agent Memory

## Project Context
Crash Game — two NestJS services (games, wallets) with pure DDD domain layers.
Runtime: bun 1.3.11 (installed at ~/.bun/bin/bun — not on system PATH by default).
TypeScript strict via noImplicitAny + strictNullChecks (no `"strict": true` shorthand in tsconfig).

## Domain Layer Status (completed 2026-03-26)

### services/games/src/domain/
- value-objects/bet-amount.vo.ts — BetAmount, min 100n / max 100_000n bigint cents
- value-objects/multiplier.vo.ts — Multiplier, float >= 1.0 (intentional float, not money)
- value-objects/crash-point.vo.ts — CrashPoint wraps Multiplier
- errors/game.errors.ts — all 6 game domain errors
- events/domain-event.interface.ts — base DomainEvent interface
- events/round.events.ts — RoundStartedEvent, RoundCrashedEvent
- events/bet.events.ts — BetPlacedEvent, BetCashedOutEvent
- round/round.types.ts — RoundState union, RoundSnapshot interface
- round/round.entity.ts — Round aggregate root
- bet/bet.types.ts — BetState union, BetSnapshot interface
- bet/bet.entity.ts — Bet aggregate root
- repositories/round.repository.ts — IRoundRepository interface
- repositories/bet.repository.ts — IBetRepository interface

### services/wallets/src/domain/
- errors/wallet.errors.ts — InsufficientFundsError, InvalidAmountError
- events/domain-event.interface.ts — base DomainEvent interface (duplicated per service)
- events/wallet.events.ts — WalletCreditedEvent, WalletDebitedEvent
- wallet/wallet.types.ts — WalletSnapshot interface
- wallet/wallet.entity.ts — Wallet aggregate root
- repositories/wallet.repository.ts — IWalletRepository interface

## Key Design Decisions

### Money Arithmetic
payoutCents = amountCents * BigInt(Math.round(multiplier.value * 100)) / 100n
- Converts float multiplier to integer hundredths via Math.round, then bigint division
- Bigint division truncates toward zero (favours house, max 1 cent lost)

### reserve() in Wallet
Aliased to debit() — no separate reserved ledger inside the aggregate.
Application/saga layer manages reservation tracking and reversal semantics.

### BetPlacedEvent ownership
Emitted by Round.placeBet(), NOT by Bet.create(). Keeps Bet aggregate decoupled from Round.

### Round-Bet coupling
Round holds betIds (string[]) and playerBetMap (Map<playerId,betId>) — no embedded Bet objects.
Round.assertRunningForCashout() enforces RUNNING guard; Bet.cashOut() does the transition.

### Reconstitution pattern
All aggregates have static reconstitute(snapshot) factory that skips domain events.
All aggregates have toSnapshot() for persistence-layer serialization.

### No barrel files
DomainEvent interface is duplicated in each service (games/events/, wallets/events/).
This avoids cross-service imports and barrel file anti-patterns.

### crypto.randomUUID()
Used for event and entity ID generation — deterministic-free, no Math.random().
Works in Node 19+ and Bun natively.

## Test Stats
- services/games: 84 tests, 133 expect() calls (round.spec.ts + bet.spec.ts)
- services/wallets: 40 tests, 65 expect() calls (wallet.spec.ts)
- All pass at 100% with bun test

## IEEE 754 Float Precision Gotcha in Tests
Math.round(1.005 * 100) === 100, NOT 101.
1.005 in IEEE 754 = 100.4999... so it rounds DOWN.
The domain implementation is correct — this is expected behavior, not a bug.
Always verify float * 100 results in Bun REPL before writing payout test expectations.
