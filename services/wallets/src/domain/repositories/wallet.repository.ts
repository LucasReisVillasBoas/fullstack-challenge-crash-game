import { Wallet } from '../wallet/wallet.entity';

/**
 * IWalletRepository — pure domain interface for Wallet persistence.
 *
 * No implementation details, no ORM decorators, no DB client imports.
 * Concrete adapters live in the infrastructure layer.
 */
export interface IWalletRepository {
  /**
   * Retrieves the Wallet belonging to the specified player.
   *
   * @param playerId - Player UUID.
   * @returns The reconstituted Wallet aggregate, or null if not found.
   */
  findByPlayerId(playerId: string): Promise<Wallet | null>;

  /**
   * Persists a Wallet aggregate (insert or update).
   * Repository implementations must enforce optimistic concurrency via
   * the Wallet.version field.
   *
   * @param wallet - The Wallet aggregate to save.
   */
  save(wallet: Wallet): Promise<void>;
}
