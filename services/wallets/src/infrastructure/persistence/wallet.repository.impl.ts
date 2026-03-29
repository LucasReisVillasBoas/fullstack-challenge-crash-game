import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { Wallet } from '../../domain/wallet/wallet.entity';
import type { IWalletRepository } from '../../domain/repositories/wallet.repository';
import { WalletOrmEntity, WalletOrmEntityType } from './entities/wallet.orm-entity';
import { ProcessedEventOrmEntity } from './entities/processed-event.orm-entity';
import { WalletMapper } from './wallet.mapper';

/**
 * OptimisticLockConflictError — thrown when a concurrent write is detected
 * (stale version check fails). Callers should NACK with requeue=true.
 */
export class OptimisticLockConflictError extends Error {
  constructor(playerId: string) {
    super(`Optimistic lock conflict for player wallet "${playerId}". Retry.`);
    this.name = 'OptimisticLockConflictError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export const WALLET_REPOSITORY = Symbol('IWalletRepository');

@Injectable()
export class PrismaWalletRepository implements IWalletRepository {
  constructor(readonly em: EntityManager) {}

  async findByPlayerId(playerId: string): Promise<Wallet | null> {
    const orm = await this.em.findOne(WalletOrmEntity, { playerId } as any);
    if (!orm) return null;
    return WalletMapper.toDomain(orm as unknown as WalletOrmEntityType);
  }

  /**
   * Persists a Wallet with optimistic locking.
   *
   * - version === 0  →  new wallet, plain insert via em.create + flush.
   * - version > 0    →  update WHERE version = (snapshot.version - 1).
   *                    If 0 rows updated → concurrent modification → throw.
   */
  async save(wallet: Wallet): Promise<void> {
    const snapshot = wallet.toSnapshot();

    if (snapshot.version === 0) {
      // Brand-new wallet — simple insert (create auto-persists in v7)
      this.em.create(WalletOrmEntity, {
        id: snapshot.id,
        playerId: snapshot.playerId,
        balanceCents: snapshot.balanceCents,
        version: snapshot.version,
        createdAt: snapshot.createdAt,
        updatedAt: snapshot.updatedAt,
      } as any);
      await this.em.flush();
      return;
    }

    // The domain increments version on every mutation.
    // snapshot.version is the NEW version; snapshot.version - 1 is what is
    // currently in the database. Enforce with a conditional UPDATE.
    const previousVersion = snapshot.version - 1;

    const rowsUpdated = await this.em.nativeUpdate(
      WalletOrmEntity,
      { playerId: snapshot.playerId, version: previousVersion } as any,
      {
        balanceCents: snapshot.balanceCents,
        version: snapshot.version,
        updatedAt: snapshot.updatedAt,
      } as any,
    );

    if (rowsUpdated === 0) {
      throw new OptimisticLockConflictError(snapshot.playerId);
    }
  }

  /**
   * Checks whether a processed_events row exists for the given messageId.
   * Call inside a transaction block.
   */
  async isMessageProcessed(
    em: EntityManager,
    messageId: string,
  ): Promise<boolean> {
    const existing = await em.findOne(ProcessedEventOrmEntity, { messageId } as any);
    return existing !== null;
  }

  /**
   * Inserts a processed_events record. Does NOT flush — the caller is
   * responsible for flushing (or the transactional callback auto-flushes).
   */
  async markMessageProcessed(
    em: EntityManager,
    messageId: string,
    eventType: string,
  ): Promise<void> {
    const record = em.create(ProcessedEventOrmEntity, {
      messageId,
      eventType,
      processedAt: new Date(),
    } as any);
    em.persist(record);
  }
}
