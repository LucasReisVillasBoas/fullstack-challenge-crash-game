import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { Round } from '../../domain/round/round.entity';
import type { IRoundRepository } from '../../domain/repositories/round.repository';
import { RoundOrmEntity, RoundOrmEntityType } from './entities/round.orm-entity';
import { BetOrmEntity, BetOrmEntityType } from './entities/bet.orm-entity';
import { RoundMapper } from './round.mapper';

export const ROUND_REPOSITORY = Symbol('IRoundRepository');

@Injectable()
export class PrismaRoundRepository implements IRoundRepository {
  constructor(readonly em: EntityManager) {}

  async findById(id: string): Promise<Round | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const orm = await this.em.findOne(RoundOrmEntity as any, { id } as any);
    if (!orm) return null;
    const playerBetMap = await this.buildPlayerBetMap((orm as unknown as RoundOrmEntityType).id);
    return RoundMapper.toDomain(orm as unknown as RoundOrmEntityType, playerBetMap);
  }

  /**
   * Returns the current active round: one in WAITING_BETS or RUNNING status.
   */
  async findCurrent(): Promise<Round | null> {
    const orm = await this.em.findOne(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      RoundOrmEntity as any,
      { status: { $in: ['WAITING_BETS', 'RUNNING'] } } as any,
      { orderBy: { createdAt: 'DESC' } } as any,
    );
    if (!orm) return null;
    const playerBetMap = await this.buildPlayerBetMap((orm as unknown as RoundOrmEntityType).id);
    return RoundMapper.toDomain(orm as unknown as RoundOrmEntityType, playerBetMap);
  }

  /**
   * Returns paginated history of CRASHED rounds, newest first.
   */
  async findHistory(
    page: number,
    limit: number,
  ): Promise<{ data: Round[]; total: number }> {
    const offset = (page - 1) * limit;
    const [orms, total] = await this.em.findAndCount(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      RoundOrmEntity as any,
      { status: 'CRASHED' } as any,
      { orderBy: { createdAt: 'DESC' }, limit, offset } as any,
    );

    const data: Round[] = [];
    for (const orm of orms as unknown as RoundOrmEntityType[]) {
      const playerBetMap = await this.buildPlayerBetMap(orm.id);
      data.push(RoundMapper.toDomain(orm, playerBetMap));
    }

    return { data, total };
  }

  async save(round: Round): Promise<void> {
    const partial = RoundMapper.toPersistence(round);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const existing = await this.em.findOne(RoundOrmEntity as any, { id: partial.id } as any);

    if (!existing) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.em.create(RoundOrmEntity as any, partial as any);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.em.assign(existing as any, partial as any);
    }

    await this.em.flush();
  }

  /**
   * Saves a round with additional fields not in the domain snapshot
   * (serverSeed, serverSeedHash, clientSeed, nonce, bettingEndsAt).
   */
  async saveWithSeedData(
    round: Round,
    extraFields: {
      serverSeed: string;
      serverSeedHash: string;
      clientSeed: string;
      nonce: number;
      bettingEndsAt: Date;
    },
  ): Promise<void> {
    const partial = RoundMapper.toPersistence(round);
    const full = { ...partial, ...extraFields };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const existing = await this.em.findOne(RoundOrmEntity as any, { id: partial.id } as any);

    if (!existing) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.em.create(RoundOrmEntity as any, full as any);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.em.assign(existing as any, full as any);
    }

    await this.em.flush();
  }

  /**
   * Fetches raw ORM row with seed data (needed by use cases that reveal seeds).
   */
  async findRawById(id: string): Promise<RoundOrmEntityType | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const orm = await this.em.findOne(RoundOrmEntity as any, { id } as any);
    return orm ? (orm as unknown as RoundOrmEntityType) : null;
  }

  /**
   * Fetches the current round's raw ORM entity (with seeds).
   */
  async findCurrentRaw(): Promise<RoundOrmEntityType | null> {
    const orm = await this.em.findOne(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      RoundOrmEntity as any,
      { status: { $in: ['WAITING_BETS', 'RUNNING'] } } as any,
      { orderBy: { createdAt: 'DESC' } } as any,
    );
    return orm ? (orm as unknown as RoundOrmEntityType) : null;
  }

  private async buildPlayerBetMap(roundId: string): Promise<Map<string, string>> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bets = await this.em.find(BetOrmEntity as any, { roundId } as any);
    const map = new Map<string, string>();
    for (const bet of bets as unknown as BetOrmEntityType[]) {
      map.set(bet.playerId, bet.id);
    }
    return map;
  }
}
