# Provably Fair Implementer — Persistent Memory

## Project Context
- Service: `services/games` (NestJS app, but domain layer is pure TypeScript)
- Test runner: `bun test` (bun:test, not Jest/Vitest)
- bun binary: `/Users/lucasreis/.bun/bin/bun`
- Run tests: `cd services/games && bun test tests/unit/domain/provably-fair.spec.ts`

## Implemented Files
- `services/games/src/domain/provably-fair/provably-fair.service.ts`
- `services/games/src/domain/provably-fair/provably-fair.errors.ts`
- `services/games/tests/unit/domain/provably-fair.spec.ts`

## Algorithm (Canonical — do not deviate)
```
combined = clientSeed + ':' + nonce
hmac     = HMAC-SHA256(key=serverSeed, data=combined)
h        = parseInt(hmac.slice(0,8), 16)
e        = 2^32
if h % 33 === 0 → return 1.00   (house edge ~3%)
else            → max(1.00, floor((100 * e * 0.96) / (e - h)) / 100)
```

## Hard-Coded Test Vectors (pre-computed, verified)
| Vector | serverSeed | clientSeed | nonce | expected crashPoint |
|--------|-----------|-----------|-------|---------------------|
| V1 nonce=1 | `aaa...a1` (63×a+1) | `bbb...b` (64×b) | 1 | **1.00** (h%33===0, h=2925887778) |
| V1 nonce=2 | same | same | 2 | **1.02** (h=255378835, h%33=19) |
| House edge | `deadbeef...` (×4) | `cafebabe...` (×4) | 76 | **1.00** (h=2207019936, h%33===0) |

## Hash Chain Constants
- Genesis seed (round 1): `provably-fair-genesis-seed-crash-game-v1`
- Genesis hash: `fa797d0b8d46f3cf41e089fb60e1852f09f0c59cb05b10d6e129abce6bac143a`
- SHA256 of V1_SERVER: `7359adfaf57eed91c3da9d0b6a88c54d5c9c1c24fe9851a3b35bc9f12132ec5d`

## Key Implementation Decisions
- `generateClientSeed(previousServerSeed?)` — omitting arg uses genesis seed
- `verify()` uses tolerance `Math.abs(calculated - claimed) < 0.001`
- `verify()` wraps `calculateCrashPoint` in try/catch and returns false on error
- No NestJS decorators anywhere in the service

## Test Suite Results (29 tests, 0 failures)
See `tests/unit/domain/provably-fair.spec.ts` for full coverage list.
