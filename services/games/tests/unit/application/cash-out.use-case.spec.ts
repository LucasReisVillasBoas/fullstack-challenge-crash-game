/**
 * CashOutUseCase — unit tests.
 *
 * Strategy:
 *   - CashOutUseCase uses EntityManager directly for pessimistic-lock transaction.
 *   - em.transactional() callback must be executed so outbox assertions work.
 *   - em.findOne inside the callback must return a mock BetOrmEntity so the
 *     assign path is triggered. The mock BetOrmEntity is a plain object.
 *   - RoundStateService is mocked to return a fixed multiplier.
 *   - No NestJS, no database, no RabbitMQ.
 */
import { describe, it, expect, beforeEach, mock } from 'bun:test';
import { CashOutUseCase, CashOutInput } from '../../../src/application/use-cases/cash-out.use-case';
import { Round } from '../../../src/domain/round/round.entity';
import { Bet } from '../../../src/domain/bet/bet.entity';
import { BetAmount } from '../../../src/domain/value-objects/bet-amount.vo';
import {
  RoundNotRunningError,
  BetAlreadySettledError,
} from '../../../src/domain/errors/game.errors';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRunningRound(id = 'round-1'): Round {
  const round = Round.create(id);
  round.startRound();
  round.pullDomainEvents();
  return round;
}

function makeWaitingRound(id = 'round-1'): Round {
  return Round.create(id);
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

function makeSettledBet(): Bet {
  const bet = makePendingBet();
  bet.markAsLost();
  return bet;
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
  findById: ReturnType<typeof mock>;
}

interface MockBetRepo {
  findByRoundAndPlayer: ReturnType<typeof mock>;
}

interface MockRoundStateService {
  getCurrentMultiplier: ReturnType<typeof mock>;
  getState: ReturnType<typeof mock>;
}

interface MakeMocksOpts {
  round?: Round | null;
  bet?: Bet | null;
  currentMultiplier?: number;
}

function makeMocks(opts: MakeMocksOpts = {}) {
  const {
    round = makeRunningRound(),
    bet = makePendingBet(),
    currentMultiplier = 2.5,
  } = opts;

  // Outbox call capture
  const outboxCalls: Array<{ eventType: string; payload: Record<string, unknown> }> = [];

  // Simulate a fake BetOrmEntity row for the pessimistic findOne inside transactional
  const fakeBetOrm = { id: bet?.id ?? 'bet-1', status: 'PENDING' };

  const em: MockEm = {
    transactional: mock(async (cb: (txEm: MockEm) => Promise<void>) => {
      await cb(em);
    }),
    create: mock((_entity: unknown, data: { eventType?: string; payload?: Record<string, unknown> }) => {
      if (data?.eventType) {
        outboxCalls.push({ eventType: data.eventType, payload: data.payload ?? {} });
      }
    }),
    // Returns fakeBetOrm for bet lookup, null for others
    findOne: mock(async (_entity: unknown, filter: { id?: string }) => {
      if (filter?.id && filter.id === (bet?.id ?? 'bet-1')) {
        return fakeBetOrm;
      }
      return null;
    }),
    assign: mock((_orm: unknown, _data: unknown) => undefined),
  };

  const roundRepo: MockRoundRepo = {
    findById: mock(async (_id: string) => round),
  };

  const betRepo: MockBetRepo = {
    findByRoundAndPlayer: mock(async (_rid: string, _pid: string) => bet),
  };

  const roundStateService: MockRoundStateService = {
    getCurrentMultiplier: mock(() => currentMultiplier),
    getState: mock(() => ({
      roundId: round?.id ?? 'round-1',
      status: 'RUNNING',
      crashPoint: 5.0,
      serverSeedHash: 'hash-xxx',
      startTimestamp: Date.now() - 5000,
      currentMultiplier,
      bettingEndsAt: null,
    })),
  };

  return { em, roundRepo, betRepo, roundStateService, outboxCalls, fakeBetOrm };
}

// ---------------------------------------------------------------------------
// Default valid input
// ---------------------------------------------------------------------------

const validInput: CashOutInput = {
  playerId: 'player-1',
  roundId: 'round-1',
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CashOutUseCase', () => {
  // Happy path -------------------------------------------------------------------

  describe('execute — sucesso com round RUNNING e bet PENDING', () => {
    it('retorna { betId, multiplier, payoutCents }', async () => {
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({
        currentMultiplier: 2.5,
        bet: makePendingBet({ amountCents: 1000n }),
      });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      const output = await useCase.execute(validInput);

      expect(output.betId).toBe('bet-1');
      expect(output.multiplier).toBe(2.5);
      expect(typeof output.payoutCents).toBe('bigint');
    });

    it('calcula payout correto: 1000n * 2.5x = 2500n', async () => {
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({
        currentMultiplier: 2.5,
        bet: makePendingBet({ amountCents: 1000n }),
      });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      const output = await useCase.execute(validInput);

      expect(output.payoutCents).toBe(2500n);
    });

    it('calcula payout: 500n * 3.0x = 1500n', async () => {
      const bet = makePendingBet({ amountCents: 500n });
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({
        currentMultiplier: 3.0,
        bet,
      });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      const output = await useCase.execute(validInput);

      expect(output.payoutCents).toBe(1500n);
    });

    it('calcula payout: 2000n * 1.5x = 3000n', async () => {
      const bet = makePendingBet({ amountCents: 2000n });
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({
        currentMultiplier: 1.5,
        bet,
      });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      const output = await useCase.execute(validInput);

      expect(output.payoutCents).toBe(3000n);
    });

    it('bet.state é CASHED_OUT após cashout', async () => {
      const bet = makePendingBet({ amountCents: 1000n });
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({ bet });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await useCase.execute(validInput);

      // The use case calls bet.cashOut() on the domain object in memory
      expect(bet.state).toBe('CASHED_OUT');
    });

    it('chama em.transactional exatamente uma vez', async () => {
      const { em, roundRepo, betRepo, roundStateService } = makeMocks();
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await useCase.execute(validInput);

      expect(em.transactional.mock.calls.length).toBe(1);
    });

    it('insere exatamente um evento Outbox com eventType = "bet.cashed_out"', async () => {
      const { em, roundRepo, betRepo, roundStateService, outboxCalls } = makeMocks();
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await useCase.execute(validInput);

      const outboxEvents = outboxCalls.filter((c) => c.eventType === 'bet.cashed_out');
      expect(outboxEvents.length).toBe(1);
    });

    it('payload do Outbox tem payoutCents e multiplier como string', async () => {
      const { em, roundRepo, betRepo, roundStateService, outboxCalls } = makeMocks({
        currentMultiplier: 2.5,
        bet: makePendingBet({ amountCents: 1000n }),
      });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await useCase.execute(validInput);

      const outboxEvent = outboxCalls.find((c) => c.eventType === 'bet.cashed_out');
      expect(outboxEvent).toBeDefined();
      expect(typeof outboxEvent!.payload.payoutCents).toBe('string');
      expect(typeof outboxEvent!.payload.multiplier).toBe('string');
      expect(outboxEvent!.payload.payoutCents).toBe('2500');
      expect(outboxEvent!.payload.multiplier).toBe('2.5');
    });

    it('payload do Outbox inclui betId, roundId e playerId', async () => {
      const bet = makePendingBet({ id: 'bet-99', roundId: 'round-1', playerId: 'player-1' });
      const { em, roundRepo, betRepo, roundStateService, outboxCalls } = makeMocks({ bet });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await useCase.execute(validInput);

      const outboxEvent = outboxCalls.find((c) => c.eventType === 'bet.cashed_out');
      expect(outboxEvent!.payload.betId).toBe('bet-99');
      expect(outboxEvent!.payload.roundId).toBe('round-1');
      expect(outboxEvent!.payload.playerId).toBe('player-1');
    });

    it('multiplier capturado vem do RoundStateService.getCurrentMultiplier()', async () => {
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({ currentMultiplier: 4.75 });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      const output = await useCase.execute(validInput);

      expect(roundStateService.getCurrentMultiplier.mock.calls.length).toBe(1);
      expect(output.multiplier).toBe(4.75);
    });
  });

  // Error: round not RUNNING -----------------------------------------------------

  describe('execute — lança RoundNotRunningError', () => {
    it('lança quando roundRepo.findById retorna null', async () => {
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({ round: null });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await expect(useCase.execute(validInput)).rejects.toThrow(RoundNotRunningError);
    });

    it('lança quando round está em WAITING_BETS', async () => {
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({ round: makeWaitingRound() });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await expect(useCase.execute(validInput)).rejects.toThrow(RoundNotRunningError);
    });

    it('erro tem nome RoundNotRunningError', async () => {
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({ round: makeWaitingRound() });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await expect(useCase.execute(validInput)).rejects.toMatchObject({
        name: 'RoundNotRunningError',
      });
    });

    it('não executa transação quando round não está RUNNING', async () => {
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({ round: makeWaitingRound() });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await useCase.execute(validInput).catch(() => undefined);

      expect(em.transactional.mock.calls.length).toBe(0);
    });
  });

  // Error: no bet found ----------------------------------------------------------

  describe('execute — lança BetAlreadySettledError quando bet não existe', () => {
    it('lança BetAlreadySettledError quando findByRoundAndPlayer retorna null', async () => {
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({ bet: null });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await expect(useCase.execute(validInput)).rejects.toThrow(BetAlreadySettledError);
    });

    it('lança BetAlreadySettledError quando bet já está LOST', async () => {
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({ bet: makeSettledBet() });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await expect(useCase.execute(validInput)).rejects.toThrow(BetAlreadySettledError);
    });

    it('não executa transação quando bet não encontrado', async () => {
      const { em, roundRepo, betRepo, roundStateService } = makeMocks({ bet: null });
      const useCase = new CashOutUseCase(em as any, roundRepo as any, betRepo as any, roundStateService as any);

      await useCase.execute(validInput).catch(() => undefined);

      expect(em.transactional.mock.calls.length).toBe(0);
    });
  });
});
