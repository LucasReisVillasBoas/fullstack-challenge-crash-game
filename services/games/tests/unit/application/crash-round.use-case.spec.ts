/**
 * CrashRoundUseCase — unit tests.
 *
 * Strategy:
 *   - CrashRoundUseCase calls roundRepository.findRawById() and findById()
 *     separately, then finds pending bets, then runs a transaction.
 *   - em.transactional callback must run so assertions on em.create (outbox)
 *     and em.findOne/assign (round + bets) can be verified.
 *   - The em.findOne inside transactional returns mock ORM entities.
 *   - No NestJS, no database, no RabbitMQ.
 */
import { describe, it, expect, beforeEach, mock } from 'bun:test';
import { CrashRoundUseCase, CrashRoundInput } from '../../../src/application/use-cases/crash-round.use-case';
import { Round } from '../../../src/domain/round/round.entity';
import { Bet } from '../../../src/domain/bet/bet.entity';
import { BetAmount } from '../../../src/domain/value-objects/bet-amount.vo';
import { RoundNotRunningError } from '../../../src/domain/errors/game.errors';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRunningRound(id = 'round-1'): Round {
  const round = Round.create(id);
  round.startRound();
  round.pullDomainEvents();
  return round;
}

function makeCrashedRound(id = 'round-1'): Round {
  const round = Round.create(id);
  round.startRound();
  round.pullDomainEvents();
  // We cannot call round.crash() without a CrashPoint; reconstitute instead
  const snapshot = round.toSnapshot();
  snapshot.state = 'CRASHED' as any;
  return Round.reconstitute(snapshot, new Map());
}

function makePendingBet(opts?: {
  id?: string;
  roundId?: string;
  playerId?: string;
  amountCents?: bigint;
}): Bet {
  const {
    id = 'bet-1',
    roundId = 'round-1',
    playerId = 'player-1',
    amountCents = 1000n,
  } = opts ?? {};
  return Bet.create(roundId, playerId, new BetAmount(amountCents), id);
}

/** Minimal raw round ORM entity — the shape CrashRoundUseCase reads from findRawById */
function makeRawRound(opts?: {
  id?: string;
  crashPoint?: number;
  serverSeed?: string;
  clientSeed?: string;
  nonce?: number;
}) {
  return {
    id: opts?.id ?? 'round-1',
    status: 'RUNNING',
    crashPoint: opts?.crashPoint ?? 2.5,
    serverSeed: opts?.serverSeed ?? 'secret-server-seed-revealed-after-crash',
    clientSeed: opts?.clientSeed ?? 'client-seed-hash',
    nonce: opts?.nonce ?? 1,
    serverSeedHash: 'public-hash',
    bettingEndsAt: null,
    startedAt: new Date(),
    crashedAt: null,
    createdAt: new Date(),
  };
}

// ---------------------------------------------------------------------------
// Mock factory
// ---------------------------------------------------------------------------

interface MockEm {
  transactional: ReturnType<typeof mock>;
  create: ReturnType<typeof mock>;
  findOne: ReturnType<typeof mock>;
  assign: ReturnType<typeof mock>;
}

interface MockRoundRepo {
  findRawById: ReturnType<typeof mock>;
  findById: ReturnType<typeof mock>;
}

interface MockBetRepo {
  findPendingByRound: ReturnType<typeof mock>;
  findByRoundAndPlayer: ReturnType<typeof mock>;
  save: ReturnType<typeof mock>;
}

interface MakeMocksOpts {
  round?: Round | null;
  rawRound?: ReturnType<typeof makeRawRound> | null;
  pendingBets?: Bet[];
}

function makeMocks(opts: MakeMocksOpts = {}) {
  const {
    round = makeRunningRound(),
    rawRound = makeRawRound(),
    pendingBets = [makePendingBet({ id: 'bet-1' }), makePendingBet({ id: 'bet-2' })],
  } = opts;

  const outboxCalls: Array<{ eventType: string; payload: Record<string, unknown> }> = [];
  const assignCalls: Array<[unknown, unknown]> = [];

  // ORM entity stubs returned inside the transaction
  const fakeRoundOrm = rawRound ? { id: rawRound.id, status: 'RUNNING' } : null;
  const fakeBetOrms: Record<string, unknown> = {};
  for (const bet of pendingBets) {
    fakeBetOrms[bet.id] = { id: bet.id, status: 'PENDING' };
  }

  const em: MockEm = {
    transactional: mock(async (cb: (txEm: MockEm) => Promise<void>) => {
      await cb(em);
    }),
    create: mock((_entity: unknown, data: { eventType?: string; payload?: Record<string, unknown> }) => {
      if (data?.eventType) {
        outboxCalls.push({ eventType: data.eventType, payload: data.payload ?? {} });
      }
    }),
    findOne: mock(async (_entity: unknown, filter: { id?: string }) => {
      if (!filter?.id) return null;
      // Return round ORM if id matches round
      if (fakeRoundOrm && filter.id === fakeRoundOrm.id) return fakeRoundOrm;
      // Return bet ORM if id matches a pending bet
      if (fakeBetOrms[filter.id]) return fakeBetOrms[filter.id];
      return null;
    }),
    assign: mock((_orm: unknown, data: unknown) => {
      assignCalls.push([_orm, data]);
    }),
  };

  const roundRepo: MockRoundRepo = {
    findRawById: mock(async (_id: string) => rawRound),
    findById: mock(async (_id: string) => round),
  };

  const betRepo: MockBetRepo = {
    findPendingByRound: mock(async (_roundId: string) => pendingBets),
    findByRoundAndPlayer: mock(async () => null),
    save: mock(async (_bet: Bet) => undefined),
  };

  return { em, roundRepo, betRepo, outboxCalls, assignCalls };
}

// ---------------------------------------------------------------------------
// Default input
// ---------------------------------------------------------------------------

const validInput: CrashRoundInput = { roundId: 'round-1' };

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CrashRoundUseCase', () => {
  // Happy path -------------------------------------------------------------------

  describe('execute — crash bem-sucedido com round RUNNING', () => {
    it('retorna { roundId, crashPoint, serverSeed, clientSeed, nonce }', async () => {
      const rawRound = makeRawRound({ crashPoint: 2.5, serverSeed: 'real-server-seed', nonce: 1 });
      const { em, roundRepo, betRepo } = makeMocks({ rawRound });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      const output = await useCase.execute(validInput);

      expect(output.roundId).toBe('round-1');
      expect(output.crashPoint).toBe(2.5);
      expect(output.serverSeed).toBe('real-server-seed');
      expect(output.nonce).toBe(1);
    });

    it('serverSeed está presente na resposta (não é null)', async () => {
      const rawRound = makeRawRound({ serverSeed: 'revealed-seed-post-crash' });
      const { em, roundRepo, betRepo } = makeMocks({ rawRound });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      const output = await useCase.execute(validInput);

      expect(output.serverSeed).not.toBeNull();
      expect(output.serverSeed).toBe('revealed-seed-post-crash');
    });

    it('round.state === "CRASHED" após execução (mutação do aggregate)', async () => {
      const round = makeRunningRound();
      const { em, roundRepo, betRepo } = makeMocks({ round });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await useCase.execute(validInput);

      expect(round.state).toBe('CRASHED');
    });

    it('marca todas as bets PENDING como LOST', async () => {
      const bet1 = makePendingBet({ id: 'bet-1' });
      const bet2 = makePendingBet({ id: 'bet-2' });
      const { em, roundRepo, betRepo } = makeMocks({ pendingBets: [bet1, bet2] });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await useCase.execute(validInput);

      expect(bet1.state).toBe('LOST');
      expect(bet2.state).toBe('LOST');
    });

    it('chama findPendingByRound com o roundId correto', async () => {
      const { em, roundRepo, betRepo } = makeMocks();
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await useCase.execute(validInput);

      expect(betRepo.findPendingByRound.mock.calls.length).toBe(1);
      expect(betRepo.findPendingByRound.mock.calls[0][0]).toBe('round-1');
    });

    it('chama em.transactional exatamente uma vez', async () => {
      const { em, roundRepo, betRepo } = makeMocks();
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await useCase.execute(validInput);

      expect(em.transactional.mock.calls.length).toBe(1);
    });
  });

  // Outbox event -----------------------------------------------------------------

  describe('execute — evento Outbox round.crashed', () => {
    it('insere exatamente um evento Outbox com eventType = "round.crashed"', async () => {
      const { em, roundRepo, betRepo, outboxCalls } = makeMocks();
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await useCase.execute(validInput);

      const outboxEvents = outboxCalls.filter((c) => c.eventType === 'round.crashed');
      expect(outboxEvents.length).toBe(1);
    });

    it('payload.betsLost é um array com os IDs das bets marcadas como LOST', async () => {
      const bet1 = makePendingBet({ id: 'bet-A' });
      const bet2 = makePendingBet({ id: 'bet-B' });
      const { em, roundRepo, betRepo, outboxCalls } = makeMocks({ pendingBets: [bet1, bet2] });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await useCase.execute(validInput);

      const outboxEvent = outboxCalls.find((c) => c.eventType === 'round.crashed');
      expect(Array.isArray(outboxEvent!.payload.betsLost)).toBe(true);
      const betsLost = outboxEvent!.payload.betsLost as string[];
      expect(betsLost).toContain('bet-A');
      expect(betsLost).toContain('bet-B');
      expect(betsLost.length).toBe(2);
    });

    it('payload.betsLost é array vazio quando não há bets pendentes', async () => {
      const { em, roundRepo, betRepo, outboxCalls } = makeMocks({ pendingBets: [] });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await useCase.execute(validInput);

      const outboxEvent = outboxCalls.find((c) => c.eventType === 'round.crashed');
      expect(outboxEvent!.payload.betsLost).toEqual([]);
    });

    it('payload.crashPoint é string serializada do número', async () => {
      const rawRound = makeRawRound({ crashPoint: 3.14 });
      const { em, roundRepo, betRepo, outboxCalls } = makeMocks({ rawRound });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await useCase.execute(validInput);

      const outboxEvent = outboxCalls.find((c) => c.eventType === 'round.crashed');
      expect(typeof outboxEvent!.payload.crashPoint).toBe('string');
    });

    it('payload.serverSeed é o seed revelado', async () => {
      const rawRound = makeRawRound({ serverSeed: 'the-secret-now-public' });
      const { em, roundRepo, betRepo, outboxCalls } = makeMocks({ rawRound });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await useCase.execute(validInput);

      const outboxEvent = outboxCalls.find((c) => c.eventType === 'round.crashed');
      expect(outboxEvent!.payload.serverSeed).toBe('the-secret-now-public');
    });
  });

  // Error: round not RUNNING or not found ----------------------------------------

  describe('execute — lança RoundNotRunningError', () => {
    it('lança quando findRawById retorna null', async () => {
      const { em, roundRepo, betRepo } = makeMocks({ rawRound: null });
      // Also need findById to return null when rawRound is null
      roundRepo.findById = mock(async () => null);
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await expect(useCase.execute(validInput)).rejects.toThrow(RoundNotRunningError);
    });

    it('lança quando findById retorna null', async () => {
      const { em, roundRepo, betRepo } = makeMocks({ round: null });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await expect(useCase.execute(validInput)).rejects.toThrow(RoundNotRunningError);
    });

    it('lança quando round.state === "CRASHED" (já crashou)', async () => {
      const crashedRound = makeCrashedRound();
      const { em, roundRepo, betRepo } = makeMocks({ round: crashedRound });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await expect(useCase.execute(validInput)).rejects.toThrow(RoundNotRunningError);
    });

    it('erro tem nome RoundNotRunningError', async () => {
      const crashedRound = makeCrashedRound();
      const { em, roundRepo, betRepo } = makeMocks({ round: crashedRound });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await expect(useCase.execute(validInput)).rejects.toMatchObject({
        name: 'RoundNotRunningError',
      });
    });

    it('não executa transação quando round não está RUNNING', async () => {
      const crashedRound = makeCrashedRound();
      const { em, roundRepo, betRepo } = makeMocks({ round: crashedRound });
      const useCase = new CrashRoundUseCase(em as any, roundRepo as any, betRepo as any);

      await useCase.execute(validInput).catch(() => undefined);

      expect(em.transactional.mock.calls.length).toBe(0);
    });
  });
});
