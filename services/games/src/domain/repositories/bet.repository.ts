import { Bet } from '../bet/bet.entity';

/**
 * IBetRepository — pure domain interface for Bet persistence.
 *
 * No implementation details, no ORM decorators, no DB client imports.
 * Concrete adapters live in the infrastructure layer.
 */
export interface IBetRepository {
  /**
   * Retrieves a Bet by its unique identifier.
   *
   * @param id - Bet UUID.
   * @returns The reconstituted Bet aggregate, or null if not found.
   */
  findById(id: string): Promise<Bet | null>;

  /**
   * Retrieves the Bet placed by a specific player in a specific round.
   * Supports the one-bet-per-player-per-round invariant check at the
   * application layer and for reconstituting Round's playerBetMap.
   *
   * @param roundId - Round UUID.
   * @param playerId - Player UUID.
   * @returns The Bet aggregate, or null if the player has no bet in that round.
   */
  findByRoundAndPlayer(roundId: string, playerId: string): Promise<Bet | null>;

  /**
   * Persists a Bet aggregate (insert or update).
   *
   * @param bet - The Bet aggregate to save.
   */
  save(bet: Bet): Promise<void>;
}
