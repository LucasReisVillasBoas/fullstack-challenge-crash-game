import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { OutboxOrmEntity, OutboxOrmEntityType } from './entities/outbox.orm-entity';

@Injectable()
export class OutboxRepository {
  constructor(readonly em: EntityManager) {}

  /**
   * Fetches unpublished outbox events up to `limit` records, ordered by createdAt.
   */
  async findUnpublished(limit: number): Promise<OutboxOrmEntityType[]> {
    const orms = await this.em.find(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      OutboxOrmEntity as any,
      { publishedAt: null } as any,
      { orderBy: { createdAt: 'ASC' }, limit } as any,
    );
    return orms as unknown as OutboxOrmEntityType[];
  }

  /**
   * Marks a list of outbox events as published.
   */
  async markPublished(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.em.nativeUpdate(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      OutboxOrmEntity as any,
      { id: { $in: ids } } as any,
      { publishedAt: new Date() } as any,
    );
  }
}
