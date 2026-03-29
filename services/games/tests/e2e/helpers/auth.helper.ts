const KONG_BASE = 'http://localhost:8000';
const KEYCLOAK_BASE = 'http://localhost:8080';

export async function getPlayerToken(username = 'player'): Promise<string> {
  const response = await fetch(
    `${KEYCLOAK_BASE}/realms/crash-game/protocol/openid-connect/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'password',
        client_id: 'crash-game-client',
        username,
        password: 'player123',
      }),
    },
  );
  const data = await response.json();
  if (!data.access_token) {
    throw new Error(
      `Keycloak auth failed for ${username}: ${JSON.stringify(data)}`,
    );
  }
  return data.access_token;
}

export async function getCurrentRound(): Promise<Record<string, unknown>> {
  const response = await fetch(`${KONG_BASE}/games/rounds/current`);
  return response.json();
}

export async function waitForStatus(
  targetStatus: string,
  timeoutMs = 60000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const round = await getCurrentRound();
    if (round.status === targetStatus) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(
    `Timeout waiting for status: ${targetStatus} (waited ${timeoutMs}ms)`,
  );
}

/**
 * Waits until the given roundId either transitions to CRASHED or is no longer
 * the current round (meaning a new round started, which implies the old one crashed).
 *
 * Returns 'CRASHED' if we caught the CRASHED status,
 * or 'GONE' if the round was replaced before we could observe CRASHED.
 */
export async function waitForRoundToEnd(
  roundId: string,
  timeoutMs = 90000,
): Promise<'CRASHED' | 'GONE'> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const round = await getCurrentRound();
    if (round.roundId === roundId) {
      if (round.status === 'CRASHED') return 'CRASHED';
    } else {
      // New round started — the old round must have crashed
      return 'GONE';
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(
    `Timeout waiting for round ${roundId} to end (waited ${timeoutMs}ms)`,
  );
}

/**
 * Waits until a WAITING_BETS round where the player has no existing PENDING bet.
 * This allows tests to run in parallel without stepping on each other's bets.
 * Returns the roundId of the bettable round.
 */
export async function waitForBettableRound(
  token: string,
  timeoutMs = 90000,
): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const round = await getCurrentRound();
    if (round.status === 'WAITING_BETS') {
      const roundId = round.roundId as string;
      // Check if player has already bet in this round
      const betsRes = await fetch(
        `${KONG_BASE}/games/bets/me?page=1&limit=20`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const betsBody = await betsRes.json();
      const existingBet = betsBody.data?.find(
        (b: { roundId: string; status: string }) =>
          b.roundId === roundId && b.status === 'PENDING',
      );
      if (!existingBet) {
        return roundId;
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(
    `Timeout waiting for bettable round (waited ${timeoutMs}ms)`,
  );
}

export async function ensureWallet(token: string): Promise<void> {
  await fetch(`${KONG_BASE}/wallets`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
}

/**
 * Seeds a player's wallet with 100000 cents (R$1000) if their current balance
 * is below minCents. Uses the dev seed endpoint (SEED_ENABLED=true required).
 * Idempotent per playerId via inbox messageId in the wallet service.
 */
export async function ensureMinBalance(
  token: string,
  minCents = 10000n,
): Promise<void> {
  const currentBalance = await getWalletBalance(token);
  if (currentBalance >= minCents) return;

  // Decode playerId from JWT
  const payload = token.split('.')[1];
  const padded = payload + '='.repeat((4 - (payload.length % 4)) % 4);
  const decoded = JSON.parse(
    Buffer.from(padded, 'base64').toString('utf-8'),
  ) as { sub: string };
  const playerId = decoded.sub;

  await fetch(`${KONG_BASE}/wallets/seed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, amountCents: '100000' }),
  });
}

export async function getWalletBalance(token: string): Promise<bigint> {
  const res = await fetch(`${KONG_BASE}/wallets/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const wallet = await res.json();
  return BigInt(wallet.balanceCents);
}

export const KONG = KONG_BASE;
