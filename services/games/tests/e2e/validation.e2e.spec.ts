/**
 * E2E Test: Validation errors
 *
 * Uses player (the original player) for validation scenarios.
 * Uses waitForBettableRound where needed to handle parallel test execution.
 *
 * Status codes based on DomainExceptionFilter:
 *   - RoundNotAcceptingBetsError → 409 CONFLICT
 *   - InvalidBetAmountError      → 422 UNPROCESSABLE_ENTITY
 *   - BetAlreadyExistsError      → 409 CONFLICT
 *   - BetAlreadySettledError     → 409 CONFLICT (also used for "no bet" case)
 *   - No JWT                     → 401
 */
import { describe, it, expect, beforeAll } from 'bun:test';
import {
  getPlayerToken,
  waitForStatus,
  waitForBettableRound,
  ensureWallet,
  KONG,
} from './helpers/auth.helper';

describe('E2E — Erros de validação', () => {
  let token: string;

  beforeAll(async () => {
    token = await getPlayerToken('player');
    await ensureWallet(token);
  }, 15000);

  it('deve rejeitar request sem JWT com 401', async () => {
    const res = await fetch(`${KONG}/games/bets/me`);
    expect(res.status).toBe(401);
  }, 10000);

  it('deve rejeitar aposta durante RUNNING com 409 (RoundNotAcceptingBetsError)', async () => {
    await waitForStatus('RUNNING', 60000);

    const res = await fetch(`${KONG}/games/bet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amountCents: '1000' }),
    });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('RoundNotAcceptingBetsError');
  }, 70000);

  it('deve rejeitar aposta com valor abaixo do mínimo (100n) com 422', async () => {
    await waitForStatus('WAITING_BETS', 60000);

    const res = await fetch(`${KONG}/games/bet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amountCents: '50' }),
    });

    // InvalidBetAmountError maps to 422 UNPROCESSABLE_ENTITY in DomainExceptionFilter
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe('InvalidBetAmountError');
  }, 70000);

  it('deve rejeitar aposta com valor acima do máximo (100000n) com 422', async () => {
    await waitForStatus('WAITING_BETS', 60000);

    const res = await fetch(`${KONG}/games/bet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amountCents: '200000' }),
    });

    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe('InvalidBetAmountError');
  }, 70000);

  it('deve rejeitar cashout sem aposta ativa com 409 (BetAlreadySettledError)', async () => {
    // Ensure player has no active bet by waiting for a round where they haven't bet
    // Wait for RUNNING (where they have no bet) — the validation tests above don't place valid bets
    await waitForStatus('RUNNING', 30000);

    // Request cashout for a player with no bet placed in this round
    // The service throws BetAlreadySettledError with state 'NO_BET' → 409
    const res = await fetch(`${KONG}/games/bet/cashout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('BetAlreadySettledError');
  }, 70000);

  it('deve rejeitar aposta duplicada na mesma rodada com 409 (BetAlreadyExistsError)', async () => {
    // Wait for a round where player has no existing bet
    await waitForBettableRound(token, 90000);

    // Place first bet
    const firstRes = await fetch(`${KONG}/games/bet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amountCents: '100' }),
    });
    expect(firstRes.status).toBe(202);

    // Immediately try to place a second bet in the same round
    const secondRes = await fetch(`${KONG}/games/bet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amountCents: '100' }),
    });

    expect(secondRes.status).toBe(409);
    const body = await secondRes.json();
    expect(body.error).toBe('BetAlreadyExistsError');
  }, 100000);
});
