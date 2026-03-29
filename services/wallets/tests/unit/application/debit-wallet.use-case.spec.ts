import { describe, it, expect, beforeEach, mock } from 'bun:test';
import { Wallet } from '../../../src/domain/wallet/wallet.entity';
import { DebitWalletUseCase, DebitWalletInput } from '../../../src/application/use-cases/debit-wallet.use-case';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeWallet(playerId: string, balanceCents: bigint): Wallet {
  const wallet = Wallet.create(playerId, `wallet-${playerId}`);
  if (balanceCents > 0n) {
    wallet.credit(balanceCents);
    wallet.pullDomainEvents();
  }
  return wallet;
}

// ---------------------------------------------------------------------------
// Mock do EntityManager — mesma estratégia do credit test
// ---------------------------------------------------------------------------

function makeTransactionalEmMock(options: {
  wallet: Wallet | null;
  alreadyProcessed?: boolean;
}) {
  const { wallet, alreadyProcessed = false } = options;

  // Snapshot ORM correspondente ao que WalletMapper.toDomain() espera
  const walletOrm = wallet
    ? {
        id: wallet.id,
        playerId: wallet.playerId,
        balanceCents: wallet.balanceCents,
        version: wallet.version,
        createdAt: wallet.createdAt,
        updatedAt: wallet.updatedAt,
      }
    : null;

  const savedWalletData: unknown[] = [];

  const findOneMock = mock(async (_entity: unknown, query: any) => {
    if (query?.messageId !== undefined) {
      // Inbox check
      return alreadyProcessed ? { messageId: query.messageId } : null;
    }
    if (query?.playerId !== undefined) {
      // Wallet ORM lookup
      return walletOrm;
    }
    return null;
  });

  const nativeUpdateMock = mock(async (
    _entity: unknown,
    _where: unknown,
    data: any,
  ) => {
    savedWalletData.push(data);
    return 1; // sucesso: 1 linha atualizada
  });

  const createMock = mock((_entity: unknown, data: unknown) => data);
  const persistMock = mock((_record: unknown) => undefined);
  const flushMock = mock(async () => undefined);

  const txEm: any = {
    findOne: findOneMock,
    nativeUpdate: nativeUpdateMock,
    create: createMock,
    persist: persistMock,
    flush: flushMock,
  };

  const transactionalMock = mock(async (callback: (em: any) => Promise<any>) => {
    return callback(txEm);
  });

  const em: any = {
    transactional: transactionalMock,
    _txEm: txEm,
    _savedWalletData: savedWalletData,
  };

  return em;
}

// ---------------------------------------------------------------------------
// Factory do use case
// ---------------------------------------------------------------------------

function makeUseCase(em: any): DebitWalletUseCase {
  return new DebitWalletUseCase(
    null as any, // walletRepository não é usado diretamente
    em,
  );
}

// ---------------------------------------------------------------------------
// Testes
// ---------------------------------------------------------------------------

describe('DebitWalletUseCase', () => {
  describe('débito bem-sucedido', () => {
    it('debita valor corretamente: saldo 500n - debit(200n) = 300n', async () => {
      const wallet = makeWallet('player-1', 500n);
      const em = makeTransactionalEmMock({ wallet });
      const useCase = makeUseCase(em);

      const result = await useCase.execute({
        playerId: 'player-1',
        amountCents: 200n,
        messageId: 'msg-debit-1',
        eventType: 'bet.placed',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.newBalanceCents).toBe(300n);
      }
    });

    it('debita valor exato: saldo 500n - debit(500n) = 0n', async () => {
      const wallet = makeWallet('player-exact', 500n);
      const em = makeTransactionalEmMock({ wallet });
      const useCase = makeUseCase(em);

      const result = await useCase.execute({
        playerId: 'player-exact',
        amountCents: 500n,
        messageId: 'msg-exact',
        eventType: 'bet.placed',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.newBalanceCents).toBe(0n);
      }
    });

    it('persiste a wallet após débito bem-sucedido', async () => {
      const wallet = makeWallet('player-persist', 1000n);
      const em = makeTransactionalEmMock({ wallet });
      const useCase = makeUseCase(em);

      await useCase.execute({
        playerId: 'player-persist',
        amountCents: 400n,
        messageId: 'msg-persist',
        eventType: 'bet.placed',
      });

      // nativeUpdate deve ter sido chamado uma vez (save da wallet)
      expect(em._txEm.nativeUpdate.mock.calls.length).toBe(1);
    });
  });

  describe('saldo insuficiente', () => {
    it('retorna { success: false, reason: INSUFFICIENT_FUNDS } quando saldo insuficiente', async () => {
      const wallet = makeWallet('player-broke', 500n);
      const em = makeTransactionalEmMock({ wallet });
      const useCase = makeUseCase(em);

      const result = await useCase.execute({
        playerId: 'player-broke',
        amountCents: 600n, // maior que 500n
        messageId: 'msg-broke',
        eventType: 'bet.placed',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.reason).toBe('INSUFFICIENT_FUNDS');
      }
    });

    it('saldo permanece 500n após falha por saldo insuficiente (não modifica)', async () => {
      const wallet = makeWallet('player-unchanged', 500n);
      const em = makeTransactionalEmMock({ wallet });
      const useCase = makeUseCase(em);

      const result = await useCase.execute({
        playerId: 'player-unchanged',
        amountCents: 600n,
        messageId: 'msg-unchanged',
        eventType: 'bet.placed',
      });

      expect(result.success).toBe(false);

      // nativeUpdate NÃO deve ter sido chamado — nenhuma persistência em falha de negócio
      expect(em._txEm.nativeUpdate.mock.calls.length).toBe(0);
    });

    it('não persiste inbox record quando saldo insuficiente', async () => {
      const wallet = makeWallet('player-no-inbox', 100n);
      const em = makeTransactionalEmMock({ wallet });
      const useCase = makeUseCase(em);

      await useCase.execute({
        playerId: 'player-no-inbox',
        amountCents: 999n,
        messageId: 'msg-no-inbox',
        eventType: 'bet.placed',
      });

      // persist não deve ter sido chamado (sem registro no inbox)
      expect(em._txEm.persist.mock.calls.length).toBe(0);
    });
  });

  describe('wallet não encontrada', () => {
    it('retorna { success: false, reason: WALLET_NOT_FOUND } se wallet não encontrada', async () => {
      const em = makeTransactionalEmMock({ wallet: null, alreadyProcessed: false });
      const useCase = makeUseCase(em);

      const result = await useCase.execute({
        playerId: 'player-ghost',
        amountCents: 100n,
        messageId: 'msg-ghost',
        eventType: 'bet.placed',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.reason).toBe('WALLET_NOT_FOUND');
      }
    });

    it('não chama nativeUpdate quando wallet não encontrada', async () => {
      const em = makeTransactionalEmMock({ wallet: null, alreadyProcessed: false });
      const useCase = makeUseCase(em);

      await useCase.execute({
        playerId: 'player-ghost-2',
        amountCents: 100n,
        messageId: 'msg-ghost-2',
        eventType: 'bet.placed',
      });

      expect(em._txEm.nativeUpdate.mock.calls.length).toBe(0);
    });
  });

  describe('idempotência (inbox pattern)', () => {
    it('mesmo messageId duas vezes → saldo muda apenas uma vez (300n, não 100n)', async () => {
      const wallet = makeWallet('player-idem', 500n);

      // Primeira execução: débito de 200n → saldo 300n
      const em1 = makeTransactionalEmMock({ wallet, alreadyProcessed: false });
      const useCase1 = makeUseCase(em1);

      const result1 = await useCase1.execute({
        playerId: 'player-idem',
        amountCents: 200n,
        messageId: 'msg-idem-debit',
        eventType: 'bet.placed',
      });

      expect(result1.success).toBe(true);
      if (result1.success) {
        expect(result1.newBalanceCents).toBe(300n);
      }

      // Segunda execução: mesmo messageId — inbox já processado
      // Retorna saldo atual (300n) sem debitar novamente
      const walletAfterDebit = makeWallet('player-idem', 300n);
      const em2 = makeTransactionalEmMock({
        wallet: walletAfterDebit,
        alreadyProcessed: true,
      });
      const useCase2 = makeUseCase(em2);

      const result2 = await useCase2.execute({
        playerId: 'player-idem',
        amountCents: 200n,
        messageId: 'msg-idem-debit', // mesmo messageId
        eventType: 'bet.placed',
      });

      expect(result2.success).toBe(true);
      if (result2.success) {
        // Saldo deve ser 300n (não 100n — débito não aplicado novamente)
        expect(result2.newBalanceCents).toBe(300n);
      }
    });

    it('processamento idempotente não chama nativeUpdate', async () => {
      const wallet = makeWallet('player-idem-check', 300n);
      const em = makeTransactionalEmMock({ wallet, alreadyProcessed: true });
      const useCase = makeUseCase(em);

      await useCase.execute({
        playerId: 'player-idem-check',
        amountCents: 200n,
        messageId: 'msg-idem-check',
        eventType: 'bet.placed',
      });

      expect(em._txEm.nativeUpdate.mock.calls.length).toBe(0);
    });
  });
});
