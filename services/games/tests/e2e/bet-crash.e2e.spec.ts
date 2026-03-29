/**
 * E2E Test: Bet -> No cashout -> Crash -> Bet marked as LOST
 *
 * Uses player3 to avoid collisions with other test suites.
 *
 * Flow:
 *   1. Wait for a bettable WAITING_BETS round (no existing PENDING bet for player3)
 *   2. Record balance before bet
 *   3. Place bet of 500 cents
 *   4. Wait for RUNNING (do NOT cash out)
 *   5. Wait for the round to end (CRASHED or replaced by new round)
 *   6. Verify bet is marked LOST in /games/bets/me
 *   7. Verify balance was debited by at least 500 cents
 */
import { describe, it, expect, beforeAll } from 'bun:test';
import {
  getPlayerToken,
  waitForStatus,
  waitForBettableRound,
  waitForRoundToEnd,
  ensureWallet,
  ensureMinBalance,
  getWalletBalance,
  KONG,
} from './helpers/auth.helper';

describe('E2E — Aposta → Crash → Aposta perdida', () => {
  let token: string;
  let betId: string;
  let bettedRoundId: string;
  let balanceBeforeBet: bigint;

  beforeAll(async () => {
    // player3 is dedicated to this test suite
    token = await getPlayerToken('player3');
    await ensureWallet(token);
    await ensureMinBalance(token, 10000n);
  }, 15000);

  it('deve registrar aposta em WAITING_BETS com status 202', async () => {
    // Wait for a round where player3 has no existing PENDING bet
    bettedRoundId = await waitForBettableRound(token, 90000);

    balanceBeforeBet = await getWalletBalance(token);

    const res = await fetch(`${KONG}/games/bet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amountCents: '500' }),
    });

    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.betId).toBeDefined();
    betId = body.betId;
    expect(body.roundId).toBe(bettedRoundId);
    expect(body.amountCents).toBe('500');
  }, 100000);

  it('deve marcar aposta como LOST após o crash (sem cashout)', async () => {
    // Wait for RUNNING first (do NOT cash out)
    await waitForStatus('RUNNING', 30000);

    // Wait for the round to end (CRASHED status or replaced by next round)
    // Uses 100ms polling to catch the brief CRASHED window
    const outcome = await waitForRoundToEnd(bettedRoundId, 90000);

    // Give time for the crash handler to persist LOST status and events to propagate
    await new Promise((r) => setTimeout(r, 2000));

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
    // Round ended (either 'CRASHED' caught or 'GONE' after crash)
    expect(['CRASHED', 'GONE']).toContain(outcome);
    expect(myBet.status).toBe('LOST');
    expect(myBet.payoutCents).toBeNull();
    expect(myBet.cashoutMultiplier).toBeNull();
  }, 130000);

  it('saldo deve ter sido debitado pela aposta perdida', async () => {
    // Wait for RabbitMQ events to propagate to the wallet service
    await new Promise((r) => setTimeout(r, 2000));

    const balanceAfter = await getWalletBalance(token);

    // Balance before bet minus the bet amount (500) should be >= balance after
    // (wallet was debited when bet was placed, no credit on loss)
    expect(balanceAfter).toBeLessThanOrEqual(balanceBeforeBet - 500n);
  }, 10000);
});
