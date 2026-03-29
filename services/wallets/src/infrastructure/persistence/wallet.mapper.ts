import { Wallet } from '../../domain/wallet/wallet.entity';
import { WalletOrmEntityType } from './entities/wallet.orm-entity';

/**
 * WalletMapper — converts between the ORM entity row (infrastructure) and the
 * Wallet aggregate (domain). No domain logic lives here; mapping only.
 */
export class WalletMapper {
  /**
   * Converts a persisted ORM row into a reconstituted Wallet aggregate.
   */
  static toDomain(orm: WalletOrmEntityType): Wallet {
    return Wallet.reconstitute({
      id: orm.id,
      playerId: orm.playerId,
      balanceCents: orm.balanceCents,
      version: orm.version,
      createdAt: orm.createdAt,
      updatedAt: orm.updatedAt,
    });
  }
}
