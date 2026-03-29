/**
 * E2E Test: Bet -> Cashout -> Balance updated
 *
 * Uses player2 to avoid collisions with other test suites.
 *
 * Flow:
 *   1. Wait for a bettable WAITING_BETS round (no existing PENDING bet for player2)
 *   2. Place bet of 1000 cents
 *   3. Wait for RUNNING
 *   4. Let multiplier rise for 2s
 *   5. Cash out — expect multiplier > 1.0 and payoutCents > 1000n
 *   6. Verify bet appears as CASHED_OUT in /games/bets/me
 *   7. Verify wallet balance was not simply zeroed
 */
import { describe, it, expect, beforeAll } from 'bun:test';
import {
  getPlayerToken,
  waitForStatus,
  waitForBettableRound,
  ensureWallet,
  ensureMinBalance,
  getWalletBalance,
  KONG,
} from './helpers/auth.helper';

describe('E2E — Aposta → Cashout → Saldo atualizado', () => {
  let token: string;
  let initialBalance: bigint;
  let betId: string;

  beforeAll(async () => {
    // player2 is dedicated to this test suite
    token = await getPlayerToken('player2');
    await ensureWallet(token);
    await ensureMinBalance(token, 10000n);
    initialBalance = await getWalletBalance(token);
  }, 15000);

  it('deve fazer aposta durante WAITING_BETS e receber 202', async () => {
    // Wait for a round where player2 has no existing PENDING bet
    await waitForBettableRound(token, 90000);

    const res = await fetch(`${KONG}/games/bet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amountCents: '1000' }),
    });

    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.betId).toBeDefined();
    expect(typeof body.betId).toBe('string');
    expect(body.amountCents).toBe('1000');
    betId = body.betId;
  }, 100000);

  it('deve fazer cashout durante RUNNING e receber payout correto', async () => {
    await waitForStatus('RUNNING', 30000);

    // Wait 2 seconds for multiplier to rise above 1.0
    await new Promise((r) => setTimeout(r, 2000));

    const res = await fetch(`${KONG}/games/bet/cashout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json();

    // multiplier is returned as a number
    expect(typeof body.multiplier).toBe('number');
    expect(body.multiplier).toBeGreaterThan(1.0);

    // payoutCents is returned as a string (bigint serialization)
    expect(typeof body.payoutCents).toBe('string');
    expect(BigInt(body.payoutCents)).toBeGreaterThan(1000n);

    expect(body.betId).toBe(betId);
  }, 45000);

  it('deve atualizar saldo após cashout (saldo >= inicial - aposta)', async () => {
    // Wait for RabbitMQ event to propagate and wallet to update
    await new Promise((r) => setTimeout(r, 3000));

    const newBalance = await getWalletBalance(token);

    // After: balance = initialBalance - 1000 (debit) + payoutCents (credit)
    // Since payout > 1000, newBalance > initialBalance - 1000
    expect(newBalance).toBeGreaterThan(initialBalance - 1000n);
  }, 10000);

  it('deve listar aposta como CASHED_OUT em /games/bets/me', async () => {
    const res = await fetch(`${KONG}/games/bets/me?page=1&limit=20`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);

    const myBet = body.data.find(
      (b: { betId: string }) => b.betId === betId,
    );
    expect(myBet).toBeDefined();
    expect(myBet.status).toBe('CASHED_OUT');
    expect(myBet.cashoutMultiplier).toBeGreaterThan(1.0);
    expect(myBet.payoutCents).toBeDefined();
    expect(BigInt(myBet.payoutCents)).toBeGreaterThan(1000n);
  }, 10000);
});
