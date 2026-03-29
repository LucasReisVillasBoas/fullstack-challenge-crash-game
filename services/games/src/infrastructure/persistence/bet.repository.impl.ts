import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { LockMode } from '@mikro-orm/core';
import { Bet } from '../../domain/bet/bet.entity';
import type { IBetRepository } from '../../domain/repositories/bet.repository';
import { BetOrmEntity, BetOrmEntityType } from './entities/bet.orm-entity';
import { BetMapper } from './bet.mapper';

export const BET_REPOSITORY = Symbol('IBetRepository');

@Injectable()
export class PrismaBetRepository implements IBetRepository {
  constructor(readonly em: EntityManager) {}

  async findById(id: string): Promise<Bet | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const orm = await this.em.findOne(BetOrmEntity as any, { id } as any);
    if (!orm) return null;
    return BetMapper.toDomain(orm as unknown as BetOrmEntityType);
  }

  async findByRoundAndPlayer(
    roundId: string,
    playerId: string,
  ): Promise<Bet | null> {
    const orm = await this.em.findOne(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      BetOrmEntity as any,
      { roundId, playerId } as any,
    );
    if (!orm) return null;
    return BetMapper.toDomain(orm as unknown as BetOrmEntityType);
  }

  /**
   * Returns all bets by a player, paginated.
   */
  async findByPlayer(
    playerId: string,
    page: number,
    limit: number,
  ): Promise<{ data: Bet[]; total: number }> {
    const offset = (page - 1) * limit;
    const [orms, total] = await this.em.findAndCount(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      BetOrmEntity as any,
      { playerId } as any,
      { orderBy: { placedAt: 'DESC' }, limit, offset } as any,
    );

    const data = (orms as unknown as BetOrmEntityType[]).map(BetMapper.toDomain);
    return { data, total };
  }

  /**
   * Returns all PENDING bets for a round (used during crash settlement).
   */
  async findPendingByRound(roundId: string): Promise<Bet[]> {
    const orms = await this.em.find(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      BetOrmEntity as any,
      { roundId, status: 'PENDING' } as any,
    );
    return (orms as unknown as BetOrmEntityType[]).map(BetMapper.toDomain);
  }

  async save(bet: Bet): Promise<void> {
    const partial = BetMapper.toPersistence(bet);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const existing = await this.em.findOne(BetOrmEntity as any, { id: partial.id } as any);

    if (!existing) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.em.create(BetOrmEntity as any, partial as any);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.em.assign(existing as any, partial as any);
    }

    await this.em.flush();
  }

  /**
   * Saves a bet with a pessimistic write lock to prevent concurrent cashout races.
   */
  async saveWithLock(bet: Bet): Promise<void> {
    const partial = BetMapper.toPersistence(bet);

    const existing = await this.em.findOne(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      BetOrmEntity as any,
      { id: partial.id } as any,
      { lockMode: LockMode.PESSIMISTIC_WRITE } as any,
    );

    if (!existing) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.em.create(BetOrmEntity as any, partial as any);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.em.assign(existing as any, partial as any);
    }

    await this.em.flush();
  }
}
