import { describe, it, expect, beforeEach, mock } from 'bun:test';
import { Wallet } from '../../../src/domain/wallet/wallet.entity';
import type { IWalletRepository } from '../../../src/domain/repositories/wallet.repository';
import { CreateWalletUseCase } from '../../../src/application/use-cases/create-wallet.use-case';
import { WALLET_REPOSITORY } from '../../../src/infrastructure/persistence/wallet.repository.impl';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeExistingWallet(playerId: string): Wallet {
  const wallet = Wallet.create(playerId, 'existing-wallet-id');
  return wallet;
}

// ---------------------------------------------------------------------------
// Mock factory — cria um mock limpo do repositório a cada teste
// ---------------------------------------------------------------------------

function makeMockRepository(existingWallet: Wallet | null = null): IWalletRepository {
  return {
    findByPlayerId: mock(async (_playerId: string) => existingWallet),
    save: mock(async (_wallet: Wallet) => undefined),
  } as IWalletRepository;
}

// ---------------------------------------------------------------------------
// Factory do use case — injeta o repositório manualmente (sem NestJS DI)
// ---------------------------------------------------------------------------

function makeUseCase(repo: IWalletRepository): CreateWalletUseCase {
  const useCase = new CreateWalletUseCase(repo);
  return useCase;
}

// ---------------------------------------------------------------------------
// Testes
// ---------------------------------------------------------------------------

describe('CreateWalletUseCase', () => {
  describe('nova wallet (playerId não existe)', () => {
    let mockRepo: IWalletRepository;
    let useCase: CreateWalletUseCase;

    beforeEach(() => {
      // Repositório retorna null — player não tem wallet
      mockRepo = makeMockRepository(null);
      useCase = makeUseCase(mockRepo);
    });

    it('cria wallet com balanceCents = 0n para novo playerId', async () => {
      const result = await useCase.execute('player-new-1');

      expect(result.balanceCents).toBe(0n);
    });

    it('retorna created = true para wallet recém-criada', async () => {
      const result = await useCase.execute('player-new-2');

      expect(result.created).toBe(true);
    });

    it('retorna snapshot com o playerId correto', async () => {
      const playerId = 'player-new-3';
      const result = await useCase.execute(playerId);

      expect(result.playerId).toBe(playerId);
    });

    it('chama save() uma vez quando a wallet é nova', async () => {
      await useCase.execute('player-new-4');

      expect((mockRepo.save as ReturnType<typeof mock>).mock.calls.length).toBe(1);
    });

    it('chama findByPlayerId com o playerId fornecido', async () => {
      const playerId = 'player-new-5';
      await useCase.execute(playerId);

      const calls = (mockRepo.findByPlayerId as ReturnType<typeof mock>).mock.calls;
      expect(calls.length).toBe(1);
      expect(calls[0][0]).toBe(playerId);
    });
  });

  describe('wallet já existente (idempotência)', () => {
    let existingWallet: Wallet;
    let mockRepo: IWalletRepository;
    let useCase: CreateWalletUseCase;

    beforeEach(() => {
      existingWallet = makeExistingWallet('player-existing-1');
      mockRepo = makeMockRepository(existingWallet);
      useCase = makeUseCase(mockRepo);
    });

    it('retorna wallet existente sem lançar erro (idempotente)', async () => {
      // Não deve lançar WalletAlreadyExistsError
      const result = await useCase.execute('player-existing-1');

      expect(result.playerId).toBe('player-existing-1');
    });

    it('retorna created = false quando wallet já existe', async () => {
      const result = await useCase.execute('player-existing-1');

      expect(result.created).toBe(false);
    });

    it('retorna o balanceCents correto da wallet existente', async () => {
      const result = await useCase.execute('player-existing-1');

      // Wallet criada com Wallet.create() inicia com 0n
      expect(result.balanceCents).toBe(0n);
    });

    it('NÃO chama save() quando a wallet já existe', async () => {
      await useCase.execute('player-existing-1');

      expect((mockRepo.save as ReturnType<typeof mock>).mock.calls.length).toBe(0);
    });

    it('wallet existente com saldo alto retorna o saldo correto', async () => {
      const richWallet = Wallet.create('player-rich', 'rich-wallet-id');
      richWallet.credit(150000n);
      richWallet.pullDomainEvents();

      const richRepo = makeMockRepository(richWallet);
      const richUseCase = makeUseCase(richRepo);

      const result = await richUseCase.execute('player-rich');

      expect(result.balanceCents).toBe(150000n);
      expect(result.created).toBe(false);
    });
  });
});
