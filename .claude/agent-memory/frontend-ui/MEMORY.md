# Frontend Agent Memory

## API Response Shapes (Verified Against Live Backend)

### GET /games/rounds/current
Returns (no `bets` array, uses `currentMultiplier` not `multiplier`):
```json
{
  "roundId": "...",
  "status": "RUNNING",
  "serverSeedHash": "...",
  "bettingEndsAt": "...",
  "startTimestamp": 1774615855669,
  "currentMultiplier": 3.04,
  "betCount": 0
}
```
Type: `CurrentRound` — `bets` field is ABSENT from REST response (arrives only via WebSocket `round:current`).

### GET /games/rounds/history?page=1&limit=N
Returns array under key `data` (NOT `rounds`):
```json
{
  "data": [ { "roundId": "...", "crashPoint": 1.79, ... } ],
  "total": 108,
  "page": 1,
  "limit": 5
}
```
`crashPoint` is a **number** (not a string). `HistoryRound.crashPoint` typed as `number | string` for safety.

### POST /games/bet
Returns `{ betId, roundId, amountCents }` — field is `betId` (confirmed correct).

## WebSocket Event Payloads (Verified Against Backend Source 2026-03-27)

### round:current
`{ roundId, status, multiplier, serverSeedHash, bettingEndsAt, startTimestamp }` — no `bets` array.

### round:betting-start
`{ roundId, serverSeedHash, bettingEndsAt }`

### round:start
`{ roundId, startTimestamp }`

### round:tick
`{ multiplier, elapsedMs }` — multiplier is a number

### round:crashed
`{ roundId, crashPoint, serverSeed, clientSeed, nonce }` — `crashPoint` is a **number** (not string)

### bet:placed (CRITICAL)
`{ username, amountCents, status }` — **NO betId, NO playerId**.
`emitBetPlaced` is defined in gateway but **NEVER called from anywhere** (confirmed 2026-03-29).
Controller → outbox → RabbitMQ, but no consumer calls `emitBetPlaced`.

### bet:cashedout (CRITICAL)
`{ username, multiplier, payoutCents }` — **NO betId**.
`emitCashout` is also **NEVER called** — same outbox pattern with no consumer.

## Critical Bugs Fixed (2026-03-27)

### Bug 6 — BetsList always empty: bet:placed/bet:cashedout WS events never emitted (2026-03-29)
- Root cause: `emitBetPlaced()` and `emitCashout()` exist in `game.gateway.ts` but are called from NOWHERE.
- Controller saves to DB + outbox → outbox sends to RabbitMQ → no game-service consumer picks it up to call gateway.
- Fix: `usePlaceBet.onSuccess` now calls `addBet()` directly using REST response + username from authStore.
- Fix: `useCashout.onSuccess` now calls `updateBetCashout()` directly from REST response.
- These REST-driven store updates must persist until backend wires `emitBetPlaced`/`emitCashout`.

### Bug 1 — BetsList always empty / myBetId not set via WS
- `bet:placed` WS payload has no `betId` or `playerId`, so WS path to set `myBetId` was broken.
- Fix: `Bet.betId` and `Bet.playerId` made optional. `bet:placed` handler creates synthetic Bet with just `username/amountCents/status`.
- `myBetId` is now ONLY set from REST `usePlaceBet` `onSuccess` — not from WS.
- `BetsList` key falls back to `username-index` when `betId` is undefined.

### Bug 2 — Cash Out button never enabled
- `canCashout` checked `myBet?.status === 'PENDING'` but `myBet` was always `null` (no betId in WS events).
- Fix: removed `myBet?.status === 'PENDING'` from condition. Uses `myBetId !== null` + `!betAlreadyCashedOut`.

### Bug 3 — Payout amount showed 0 during RUNNING
- `myBet` was null so `myAmountCents` was 0.
- Fix: added `myBetAmountCents: string | null` field to gameStore, set via `setMyBet(betId, amountCents)` from REST response.
- `BetControls` reads `myBetAmountCents` directly from store for payout calculation.

### Bug 4 — bet:cashedout / updateBetCashout never matched
- `bet:cashedout` has no `betId`, but `updateBetCashout` matched on `betId` only.
- Fix: `updateBetCashout` now matches on `betId OR username`. Event passes `data.username`.

### Bug 5 — crashPoint parseFloat on number type
- `round:crashed` emits `crashPoint` as number from game engine.
- Fix: typed as `number | string`, added type guard before parseFloat.

## Build Tool
`bun` is not in PATH in this environment. Use `npm run build` instead.

## myBetId Lifecycle (Updated 2026-03-27)
- `myBetId` + `myBetAmountCents` set together via `setMyBet(betId, amountCents)` in `usePlaceBet` `onSuccess`.
- `myBetId` is cleared in `useCashout` `onSuccess`, `bet:cancelled` WS handler, and `round:betting-start` WS handler.
- Clearing `myBetId` via `setMyBetId(null)` also clears `myBetAmountCents` (handled in store action).
- WS `bet:placed` does NOT set `myBetId` — no playerId in payload.

## Cashout Mutation Pattern (Verified 2026-03-27)
- `useCashout` MUST have `onError` + `onSettled` handlers.
- `onError` must NOT clear `myBetId` — the bet may still be active server-side.
- `onSettled` always invalidates `['wallet', 'me']`.

## Detailed Notes
See `debugging.md` for full API mismatch postmortem.
