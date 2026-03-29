# Debugging Notes

## TypeError: Cannot read properties of undefined (reading 'map') — 2026-03-27

### Root Cause
`RoundHistory.tsx` called `data?.rounds.map(...)` where `rounds` is the field name in the frontend
TypeScript interface (`HistoryResponse.rounds`). However, the real backend endpoint
`GET /games/rounds/history` returns the array under the key `data`, not `rounds`.

Because `data?.rounds` evaluated to `undefined` (wrong key), the optional chain
`data?.rounds.map(...)` then tried to call `.map()` on `undefined`, crashing the app.

### API vs Type Mismatch Table

| Field | Frontend Type (`HistoryResponse`) | Real API Response |
|---|---|---|
| Array key | `rounds` | `data` |
| `crashPoint` type | `string` | `number` |
| Current round `bets` | required `RoundBet[]` | absent from REST response |
| Current round multiplier | `multiplier` | `currentMultiplier` |

### Files Changed

1. `/Users/lucasreis/Documents/projects/fullstack-challenge/frontend/src/services/game.service.ts`
   - `HistoryResponse.rounds` renamed to `HistoryResponse.data`
   - `HistoryRound.crashPoint` changed from `string` to `number | string`
   - `HistoryRound` gained optional `crashedAt?: string`
   - `CurrentRound.bets` made optional (`bets?: RoundBet[]`)
   - `CurrentRound` gained optional `startTimestamp?`, `currentMultiplier?`, `betCount?`

2. `/Users/lucasreis/Documents/projects/fullstack-challenge/frontend/src/components/RoundHistory/RoundHistory.tsx`
   - `data?.rounds.map(...)` → `(data?.data ?? []).map(...)`
   - `parseFloat(round.crashPoint)` guarded with `typeof` check
   - `!data?.rounds.length` → `!(data?.data ?? []).length`

### Safe `.map()` Calls (No Fix Needed)
- `gameStore.ts` stores: operate on `prev.bets` which is always initialized to `[]`
- `BetsList.tsx`: reads from Zustand store, always an array
- `useGameSocket.ts`: uses `data.bets ?? []` guard already
- `Toast.tsx`: `toasts` comes from a hook with array initial state
- `routes/index.tsx`: maps over a literal array constant

### Lesson
Always verify field names against the live API response before writing TypeScript interfaces.
The `curl` commands are the ground truth — not assumptions about what the backend "should" return.
