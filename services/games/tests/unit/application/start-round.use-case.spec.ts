/**
 * StartRoundUseCase — unit tests.
 *
 * Strategy:
 *   - StartRoundUseCase depends on EntityManager and ProvablyFairService.
 *   - em.transactional callback must execute to verify outbox event creation.
 *   - ProvablyFairService is mocked with fixed, deterministic return values.
 *   - No NestJS, no database, no RabbitMQ.
 */
import { describe, it, expect, beforeEach, mock } from 'bun:test';
import { StartRoundUseCase } from '../../../src/application/use-cases/start-round.use-case';

// ---------------------------------------------------------------------------
// Fixed seed values (deterministic, no Math.random)
// ---------------------------------------------------------------------------

const FIXED_SERVER_SEED = 'fixed-server-seed-64-hex-chars-aaabbbccc0000001';
const FIXED_SERVER_SEED_HASH = 'fixed-server-seed-hash-sha256-aaabbbccc00000001';
const FIXED_CLIENT_SEED = 'fixed-client-seed-sha256-of-previous-aaabbbccc001';
const FIXED_CRASH_POINT = 2.5;

// ---------------------------------------------------------------------------
// Mock factory
// ---------------------------------------------------------------------------

interface MockEm {
  transactional: ReturnType<typeof mock>;
  create: ReturnType<typeof mock>;
  findOne: ReturnType<typeof mock>;
  assign: ReturnType<typeof mock>;
}

interface MockProvablyFair {
  generateServerSeed: ReturnType<typeof mock>;
  hashServerSeed: ReturnType<typeof mock>;
  generateClientSeed: ReturnType<typeof mock>;
  calculateCrashPoint: ReturnType<typeof mock>;
  verify: ReturnType<typeof mock>;
}

interface MakeMocksOpts {
  crashPoint?: number;
}

function makeMocks(opts: MakeMocksOpts = {}) {
  const crashPoint = opts.crashPoint ?? FIXED_CRASH_POINT;

  const outboxCalls: Array<{ eventType: string; payload: Record<string, unknown> }> = [];
  const roundOrmCalls: Array<Record<string, unknown>> = [];

  const em: MockEm = {
    transactional: mock(async (cb: (txEm: MockEm) => Promise<void>) => {
      await cb(em);
    }),
    create: mock((_entity: unknown, data: Record<string, unknown>) => {
      if (data?.eventType) {
        outboxCalls.push({ eventType: data.eventType as string, payload: (data.payload ?? {}) as Record<string, unknown> });
      } else if (data?.serverSeedHash || data?.status === 'WAITING_BETS') {
        roundOrmCalls.push(data);
      }
    }),
    findOne: mock(async () => null),
    assign: mock(() => undefined),
  };

  const provablyFair: MockProvablyFair = {
    generateServerSeed: mock(() => FIXED_SERVER_SEED),
    hashServerSeed: mock((_s: string) => FIXED_SERVER_SEED_HASH),
    generateClientSeed: mock((_prev?: string) => FIXED_CLIENT_SEED),
    calculateCrashPoint: mock((_ss: string, _cs: string, _n: number) => crashPoint),
    verify: mock(() => true),
  };

  return { em, provablyFair, outboxCalls, roundOrmCalls };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('StartRoundUseCase', () => {
  // Happy path -------------------------------------------------------------------

  describe('execute — cria round com sucesso', () => {
    it('retorna um objeto com roundId como string não-vazia', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      const output = await useCase.execute();

      expect(typeof output.roundId).toBe('string');
      expect(output.roundId.length).toBeGreaterThan(0);
    });

    it('retorna serverSeedHash mas NÃO serverSeed (seed não exposto antes do crash)', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      const output = await useCase.execute();

      expect(output.serverSeedHash).toBe(FIXED_SERVER_SEED_HASH);
      // serverSeed must NOT be in the output object
      expect((output as any).serverSeed).toBeUndefined();
    });

    it('retorna clientSeed (é público)', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      const output = await useCase.execute();

      expect(output.clientSeed).toBe(FIXED_CLIENT_SEED);
    });

    it('retorna nonce = 1', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      const output = await useCase.execute();

      expect(output.nonce).toBe(1);
    });

    it('retorna crashPoint >= 1.00', async () => {
      const { em, provablyFair } = makeMocks({ crashPoint: 2.5 });
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      const output = await useCase.execute();

      expect(output.crashPoint).toBeGreaterThanOrEqual(1.0);
    });

    it('crashPoint é o valor calculado pelo ProvablyFairService', async () => {
      const { em, provablyFair } = makeMocks({ crashPoint: 3.14 });
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      const output = await useCase.execute();

      expect(output.crashPoint).toBe(3.14);
    });

    it('bettingEndsAt está no futuro (> Date.now())', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);
      const before = Date.now();

      const output = await useCase.execute({ bettingWindowMs: 10_000 });

      expect(output.bettingEndsAt).toBeInstanceOf(Date);
      expect(output.bettingEndsAt.getTime()).toBeGreaterThan(before);
    });

    it('bettingEndsAt respeita o bettingWindowMs passado', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);
      const before = Date.now();
      const WINDOW = 5_000;

      const output = await useCase.execute({ bettingWindowMs: WINDOW });

      const expectedEnd = before + WINDOW;
      // Allow 200ms tolerance for test execution time
      expect(output.bettingEndsAt.getTime()).toBeGreaterThanOrEqual(before + WINDOW - 200);
      expect(output.bettingEndsAt.getTime()).toBeLessThanOrEqual(expectedEnd + 200);
    });
  });

  // ProvablyFairService usage ----------------------------------------------------

  describe('execute — uso correto do ProvablyFairService', () => {
    it('chama generateServerSeed() uma vez', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      await useCase.execute();

      expect(provablyFair.generateServerSeed.mock.calls.length).toBe(1);
    });

    it('chama hashServerSeed() com o serverSeed gerado', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      await useCase.execute();

      expect(provablyFair.hashServerSeed.mock.calls.length).toBe(1);
      expect(provablyFair.hashServerSeed.mock.calls[0][0]).toBe(FIXED_SERVER_SEED);
    });

    it('chama generateClientSeed() sem previousServerSeed quando opts não fornecido', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      await useCase.execute();

      expect(provablyFair.generateClientSeed.mock.calls.length).toBe(1);
      expect(provablyFair.generateClientSeed.mock.calls[0][0]).toBeUndefined();
    });

    it('chama generateClientSeed() com previousServerSeed quando fornecido', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      await useCase.execute({ previousServerSeed: 'prev-seed-abc' });

      expect(provablyFair.generateClientSeed.mock.calls[0][0]).toBe('prev-seed-abc');
    });

    it('chama calculateCrashPoint() com serverSeed, clientSeed e nonce=1', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      await useCase.execute();

      expect(provablyFair.calculateCrashPoint.mock.calls.length).toBe(1);
      const [ss, cs, nonce] = provablyFair.calculateCrashPoint.mock.calls[0];
      expect(ss).toBe(FIXED_SERVER_SEED);
      expect(cs).toBe(FIXED_CLIENT_SEED);
      expect(nonce).toBe(1);
    });
  });

  // Transactional + Outbox -------------------------------------------------------

  describe('execute — persistência atômica e Outbox', () => {
    it('chama em.transactional exatamente uma vez', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      await useCase.execute();

      expect(em.transactional.mock.calls.length).toBe(1);
    });

    it('insere exatamente um evento Outbox com eventType = "round.betting_started"', async () => {
      const { em, provablyFair, outboxCalls } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      await useCase.execute();

      const outboxEvents = outboxCalls.filter((c) => c.eventType === 'round.betting_started');
      expect(outboxEvents.length).toBe(1);
    });

    it('payload do Outbox inclui roundId e serverSeedHash', async () => {
      const { em, provablyFair, outboxCalls } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      const output = await useCase.execute();

      const outboxEvent = outboxCalls.find((c) => c.eventType === 'round.betting_started');
      expect(outboxEvent!.payload.roundId).toBe(output.roundId);
      expect(outboxEvent!.payload.serverSeedHash).toBe(FIXED_SERVER_SEED_HASH);
    });

    it('payload do Outbox NÃO inclui serverSeed (seed não exposto)', async () => {
      const { em, provablyFair, outboxCalls } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      await useCase.execute();

      const outboxEvent = outboxCalls.find((c) => c.eventType === 'round.betting_started');
      expect((outboxEvent!.payload as any).serverSeed).toBeUndefined();
    });

    it('payload do Outbox inclui startsAt (número) e endsAt (número)', async () => {
      const { em, provablyFair, outboxCalls } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      await useCase.execute();

      const outboxEvent = outboxCalls.find((c) => c.eventType === 'round.betting_started');
      expect(typeof outboxEvent!.payload.startsAt).toBe('number');
      expect(typeof outboxEvent!.payload.endsAt).toBe('number');
    });

    it('cria o Round ORM entity dentro da transação', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      await useCase.execute();

      // em.create is called at least twice: round row + outbox row
      expect(em.create.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  // Default bettingWindow --------------------------------------------------------

  describe('execute — defaults', () => {
    it('usa bettingWindowMs = 10000 por padrão quando opts não fornecido', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);
      const before = Date.now();

      const output = await useCase.execute();

      // With 10s window, endsAt should be ~10s from now
      const diff = output.bettingEndsAt.getTime() - before;
      expect(diff).toBeGreaterThanOrEqual(9_800); // allow 200ms tolerance
      expect(diff).toBeLessThanOrEqual(10_200);
    });

    it('aceita execução sem argumentos (opts é opcional)', async () => {
      const { em, provablyFair } = makeMocks();
      const useCase = new StartRoundUseCase(em as any, provablyFair as any);

      await expect(useCase.execute()).resolves.toBeDefined();
    });
  });
});
