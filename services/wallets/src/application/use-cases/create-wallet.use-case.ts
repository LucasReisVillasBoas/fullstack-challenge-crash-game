import { Injectable, Inject } from '@nestjs/common';
import { Wallet } from '../../domain/wallet/wallet.entity';
import { WalletSnapshot } from '../../domain/wallet/wallet.types';
import type { IWalletRepository } from '../../domain/repositories/wallet.repository';
import { WALLET_REPOSITORY } from '../../infrastructure/persistence/wallet.repository.impl';

export interface CreateWalletOutput extends WalletSnapshot {
  created: boolean;
}

@Injectable()
export class CreateWalletUseCase {
  constructor(
    @Inject(WALLET_REPOSITORY)
    private readonly walletRepository: IWalletRepository,
  ) {}

  /**
   * Idempotent wallet creation.
   *
   * If a wallet already exists for the given playerId, return the existing
   * snapshot with `created: false`. Otherwise create, persist, and return
   * the new snapshot with `created: true`.
   */
  async execute(playerId: string): Promise<CreateWalletOutput> {
    const existing = await this.walletRepository.findByPlayerId(playerId);
    if (existing) {
      return { ...existing.toSnapshot(), created: false };
    }

    const wallet = Wallet.create(playerId);
    await this.walletRepository.save(wallet);
    return { ...wallet.toSnapshot(), created: true };
  }
}
