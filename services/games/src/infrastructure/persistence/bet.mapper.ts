import { Bet } from '../../domain/bet/bet.entity';
import type { BetOrmEntityType } from './entities/bet.orm-entity';

/**
 * BetMapper — converts between the ORM entity row (infrastructure) and the
 * Bet aggregate (domain). No domain logic lives here; mapping only.
 */
export class BetMapper {
  /**
   * Converts a persisted ORM row into a reconstituted Bet aggregate.
   */
  static toDomain(orm: BetOrmEntityType): Bet {
    return Bet.reconstitute({
      id: orm.id,
      roundId: orm.roundId,
      playerId: orm.playerId,
      amountCents: BigInt(orm.amountCents as unknown as string),
      state: orm.status as 'PENDING' | 'CASHED_OUT' | 'LOST',
      payoutCents:
        orm.payoutCents != null
          ? BigInt(orm.payoutCents as unknown as string)
          : null,
      cashoutMultiplier: orm.cashoutMultiplier ?? null,
      createdAt: orm.placedAt,
      settledAt: orm.cashedOutAt ?? null,
    });
  }

  /**
   * Converts a Bet aggregate snapshot into a partial ORM entity record
   * suitable for insert/update.
   */
  static toPersistence(domain: Bet): Partial<BetOrmEntityType> {
    const snapshot = domain.toSnapshot();
    return {
      id: snapshot.id,
      roundId: snapshot.roundId,
      playerId: snapshot.playerId,
      amountCents: snapshot.amountCents as unknown as bigint,
      status: snapshot.state,
      cashoutMultiplier: snapshot.cashoutMultiplier ?? undefined,
      payoutCents:
        snapshot.payoutCents != null
          ? (snapshot.payoutCents as unknown as bigint)
          : undefined,
      placedAt: snapshot.createdAt,
      cashedOutAt: snapshot.settledAt ?? undefined,
    };
  }
}
