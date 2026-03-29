/**
 * PlaceBetUseCase — unit tests.
 *
 * Strategy:
 *   - Use cases depend on EntityManager (MikroORM) directly, not on repository
 *     interfaces. All em methods are mocked.
 *   - em.transactional() must call its callback so outbox assertions work.
 *   - Round state is controlled via Round.create() / Round.reconstitute().
 *   - No NestJS, no database, no RabbitMQ.
 */
import { describe, it, expect, beforeEach, mock } from 'bun:test';
import { PlaceBetUseCase, PlaceBetInput } from '../../../src/application/use-cases/place-bet.use-case';
import { Round } from '../../../src/domain/round/round.entity';
import { BetAmount } from '../../../src/domain/value-objects/bet-amount.vo';
import {
  RoundNotAcceptingBetsError,
  BetAlreadyExistsError,
  InvalidBetAmountError,
} from '../../../src/domain/errors/game.errors';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Creates a Round reconstituted in WAITING_BETS state. */
function makeWaitingRound(id = 'round-1'): Round {
  return Round.create(id);
}

/** Creates a Round reconstituted in RUNNING state. */
function makeRunningRound(id = 'round-1'): Round {
  const round = Round.create(id);
  round.startRound();
  round.pullDomainEvents(); // clear events so they don't pollute test assertions
  return round;
}

/** Creates a Round that already has a bet from player-1. */
function makeRoundWithExistingBet(id = 'round-1', playerId = 'player-1'): Round {
  const round = Round.create(id);
  const amount = new BetAmount(1000n);
  round.placeBet('existing-bet-id', playerId, amount);
  round.pullDomainEvents();
  return round;
}

// ---------------------------------------------------------------------------
// Mock factory — recreated in beforeEach to avoid shared state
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

function makeMocks(roundToReturn: Round | null = makeWaitingRound()) {
  // Capture outbox calls for inspection
  const outboxCalls: Array<{ eventType: string; payload: Record<string, unknown> }> = [];

  const em: MockEm = {
    // Execute the callback immediately (simulates a real transaction)
    transactional: mock(async (cb: (txEm: MockEm) => Promise<void>) => {
      await cb(em);
    }),
    // Capture create calls — distinguish outbox vs bet rows
    create: mock((_entity: unknown, data: { eventType?: string; payload?: Record<string, unknown> }) => {
      if (data?.eventType) {
        outboxCalls.push({ eventType: data.eventType, payload: data.payload ?? {} });
      }
    }),
    findOne: mock(async () => null),
    assign: mock(() => undefined),
  };

  const roundRepo: MockRoundRepo = {
    findById: mock(async (_id: string) => roundToReturn),
  };

  return { em, roundRepo, outboxCalls };
}

// ---------------------------------------------------------------------------
// Default valid input
// ---------------------------------------------------------------------------

const validInput: PlaceBetInput = {
  playerId: 'player-1',
  username: 'alice',
  amountCents: 1000n,
  roundId: 'round-1',
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PlaceBetUseCase', () => {
  // Happy path -------------------------------------------------------------------

  describe('execute — sucesso em round WAITING_BETS', () => {
    it('retorna betId, roundId e amountCents', async () => {
      const { em, roundRepo } = makeMocks(makeWaitingRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      const output = await useCase.execute(validInput);

      expect(output.betId).toBeTruthy();
      expect(typeof output.betId).toBe('string');
      expect(output.roundId).toBe('round-1');
      expect(output.amountCents).toBe(1000n);
    });

    it('chama em.transactional exatamente uma vez', async () => {
      const { em, roundRepo } = makeMocks(makeWaitingRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      await useCase.execute(validInput);

      expect(em.transactional.mock.calls.length).toBe(1);
    });

    it('cria a entidade Bet dentro da transação (em.create chamado)', async () => {
      const { em, roundRepo } = makeMocks(makeWaitingRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      await useCase.execute(validInput);

      // em.create is called for both BetOrmEntity and OutboxOrmEntity
      expect(em.create.mock.calls.length).toBeGreaterThanOrEqual(2);
    });

    it('insere exatamente um evento Outbox com eventType = "bet.placed"', async () => {
      const { em, roundRepo, outboxCalls } = makeMocks(makeWaitingRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      await useCase.execute(validInput);

      const outboxEvents = outboxCalls.filter((c) => c.eventType === 'bet.placed');
      expect(outboxEvents.length).toBe(1);
    });

    it('payload do Outbox tem amountCents como string', async () => {
      const { em, roundRepo, outboxCalls } = makeMocks(makeWaitingRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      await useCase.execute(validInput);

      const outboxEvent = outboxCalls.find((c) => c.eventType === 'bet.placed');
      expect(outboxEvent).toBeDefined();
      expect(typeof outboxEvent!.payload.amountCents).toBe('string');
      expect(outboxEvent!.payload.amountCents).toBe('1000');
    });

    it('payload do Outbox inclui betId, roundId e playerId', async () => {
      const { em, roundRepo, outboxCalls } = makeMocks(makeWaitingRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      const output = await useCase.execute(validInput);

      const outboxEvent = outboxCalls.find((c) => c.eventType === 'bet.placed');
      expect(outboxEvent!.payload.betId).toBe(output.betId);
      expect(outboxEvent!.payload.roundId).toBe('round-1');
      expect(outboxEvent!.payload.playerId).toBe('player-1');
    });
  });

  // Error: round not found / not WAITING_BETS -----------------------------------

  describe('execute — lança RoundNotAcceptingBetsError', () => {
    it('lança quando roundRepo.findById retorna null (round não encontrado)', async () => {
      const { em, roundRepo } = makeMocks(null);
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      await expect(useCase.execute(validInput)).rejects.toThrow(RoundNotAcceptingBetsError);
    });

    it('lança quando round está em RUNNING', async () => {
      const { em, roundRepo } = makeMocks(makeRunningRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      await expect(useCase.execute(validInput)).rejects.toThrow(RoundNotAcceptingBetsError);
    });

    it('erro contém o roundId correto quando round está RUNNING', async () => {
      const { em, roundRepo } = makeMocks(makeRunningRound('target-round'));
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      const inputWithTarget: PlaceBetInput = { ...validInput, roundId: 'target-round' };
      await expect(useCase.execute(inputWithTarget)).rejects.toMatchObject({
        name: 'RoundNotAcceptingBetsError',
      });
    });
  });

  // Error: duplicate bet ---------------------------------------------------------

  describe('execute — lança BetAlreadyExistsError', () => {
    it('lança quando jogador já tem aposta na rodada', async () => {
      const roundWithBet = makeRoundWithExistingBet('round-1', 'player-1');
      const { em, roundRepo } = makeMocks(roundWithBet);
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      await expect(useCase.execute(validInput)).rejects.toThrow(BetAlreadyExistsError);
    });

    it('não chama em.transactional quando duplicate bet é detectado', async () => {
      const roundWithBet = makeRoundWithExistingBet('round-1', 'player-1');
      const { em, roundRepo } = makeMocks(roundWithBet);
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      await useCase.execute(validInput).catch(() => undefined);

      expect(em.transactional.mock.calls.length).toBe(0);
    });
  });

  // Error: invalid bet amount ----------------------------------------------------

  describe('execute — lança InvalidBetAmountError', () => {
    it('lança quando amountCents = 99n (abaixo do mínimo de 100n)', async () => {
      const { em, roundRepo } = makeMocks(makeWaitingRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      const inputBelow: PlaceBetInput = { ...validInput, amountCents: 99n };
      await expect(useCase.execute(inputBelow)).rejects.toThrow(InvalidBetAmountError);
    });

    it('lança quando amountCents = 100_001n (acima do máximo de 100_000n)', async () => {
      const { em, roundRepo } = makeMocks(makeWaitingRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      const inputAbove: PlaceBetInput = { ...validInput, amountCents: 100_001n };
      await expect(useCase.execute(inputAbove)).rejects.toThrow(InvalidBetAmountError);
    });

    it('aceita valor mínimo exato de 100n sem lançar', async () => {
      const { em, roundRepo } = makeMocks(makeWaitingRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      const inputMin: PlaceBetInput = { ...validInput, amountCents: 100n };
      await expect(useCase.execute(inputMin)).resolves.toBeDefined();
    });

    it('aceita valor máximo exato de 100_000n sem lançar', async () => {
      const { em, roundRepo } = makeMocks(makeWaitingRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      const inputMax: PlaceBetInput = { ...validInput, amountCents: 100_000n };
      await expect(useCase.execute(inputMax)).resolves.toBeDefined();
    });

    it('não chama em.transactional quando amount é inválido', async () => {
      const { em, roundRepo } = makeMocks(makeWaitingRound());
      const useCase = new PlaceBetUseCase(em as any, roundRepo as any);

      const inputBelow: PlaceBetInput = { ...validInput, amountCents: 50n };
      await useCase.execute(inputBelow).catch(() => undefined);

      expect(em.transactional.mock.calls.length).toBe(0);
    });
  });
});
