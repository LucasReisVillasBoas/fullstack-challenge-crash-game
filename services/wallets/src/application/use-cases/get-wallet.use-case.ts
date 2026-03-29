import { Injectable, Inject } from '@nestjs/common';
import { WalletSnapshot } from '../../domain/wallet/wallet.types';
import type { IWalletRepository } from '../../domain/repositories/wallet.repository';
import { WalletNotFoundError } from '../../domain/errors/wallet.errors';
import { WALLET_REPOSITORY } from '../../infrastructure/persistence/wallet.repository.impl';

@Injectable()
export class GetWalletUseCase {
  constructor(
    @Inject(WALLET_REPOSITORY)
    private readonly walletRepository: IWalletRepository,
  ) {}

  /**
   * Retrieves the wallet for the given player.
   *
   * @throws {WalletNotFoundError} if no wallet exists for the player.
   */
  async execute(playerId: string): Promise<WalletSnapshot> {
    const wallet = await this.walletRepository.findByPlayerId(playerId);
    if (!wallet) {
      throw new WalletNotFoundError(playerId);
    }
    return wallet.toSnapshot();
  }
}
