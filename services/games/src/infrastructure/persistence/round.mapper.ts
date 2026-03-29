import { Round } from '../../domain/round/round.entity';
import type { RoundOrmEntityType } from './entities/round.orm-entity';

/**
 * RoundMapper — converts between the ORM entity row (infrastructure) and the
 * Round aggregate (domain). No domain logic lives here; mapping only.
 */
export class RoundMapper {
  /**
   * Converts a persisted ORM row and associated bet rows into a reconstituted
   * Round aggregate. The playerBetMap must be provided by the repository
   * (built from persisted bets for this round).
   */
  static toDomain(
    orm: RoundOrmEntityType,
    playerBetMap: Map<string, string>,
  ): Round {
    return Round.reconstitute(
      {
        id: orm.id,
        state: orm.status as 'WAITING_BETS' | 'RUNNING' | 'CRASHED',
        betIds: [],
        createdAt: orm.createdAt,
        startedAt: orm.startedAt ?? null,
        crashedAt: orm.crashedAt ?? null,
        crashPoint: orm.crashPoint ?? null,
      },
      playerBetMap,
    );
  }

  /**
   * Converts a Round aggregate snapshot into a partial ORM entity record
   * suitable for insert/update.
   */
  static toPersistence(domain: Round): Partial<RoundOrmEntityType> {
    const snapshot = domain.toSnapshot();
    return {
      id: snapshot.id,
      status: snapshot.state,
      crashPoint: snapshot.crashPoint ?? undefined,
      startedAt: snapshot.startedAt ?? undefined,
      crashedAt: snapshot.crashedAt ?? undefined,
      createdAt: snapshot.createdAt,
    };
  }
}
