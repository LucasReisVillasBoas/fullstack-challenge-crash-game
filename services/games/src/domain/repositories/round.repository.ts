import { Round } from '../round/round.entity';

/**
 * IRoundRepository — pure domain interface for Round persistence.
 *
 * No implementation details, no ORM decorators, no DB client imports.
 * Concrete adapters live in the infrastructure layer.
 */
export interface IRoundRepository {
  /**
   * Retrieves a Round by its unique identifier.
   *
   * @param id - Round UUID.
   * @returns The reconstituted Round aggregate, or null if not found.
   */
  findById(id: string): Promise<Round | null>;

  /**
   * Persists a Round aggregate (insert or update).
   *
   * @param round - The Round aggregate to save.
   */
  save(round: Round): Promise<void>;
}
