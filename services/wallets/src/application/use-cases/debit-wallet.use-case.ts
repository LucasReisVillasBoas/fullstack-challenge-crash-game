import { Injectable, Inject, Logger } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import type { IWalletRepository } from '../../domain/repositories/wallet.repository';
import { InsufficientFundsError } from '../../domain/errors/wallet.errors';
import { PrismaWalletRepository, WALLET_REPOSITORY } from '../../infrastructure/persistence/wallet.repository.impl';
import { ProcessedEventOrmEntity } from '../../infrastructure/persistence/entities/processed-event.orm-entity';
import { WalletOrmEntity } from '../../infrastructure/persistence/entities/wallet.orm-entity';

export interface DebitWalletInput {
  playerId: string;
  amountCents: bigint;
  messageId: string;
  eventType: string;
}

export type DebitWalletOutput =
  | { success: true; newBalanceCents: bigint }
  | { success: false; reason: 'INSUFFICIENT_FUNDS' | 'WALLET_NOT_FOUND' };

@Injectable()
export class DebitWalletUseCase {
  private readonly logger = new Logger(DebitWalletUseCase.name);

  constructor(
    @Inject(WALLET_REPOSITORY)
    private readonly walletRepository: IWalletRepository,
    private readonly em: EntityManager,
  ) {}

  async execute(input: DebitWalletInput): Promise<DebitWalletOutput> {
    const { playerId, amountCents, messageId, eventType } = input;

    return this.em.transactional(async (txEm) => {
      // --- Inbox check (idempotency) ---
      const alreadyProcessed = await txEm.findOne(
        ProcessedEventOrmEntity,
        { messageId } as any,
      );

      if (alreadyProcessed) {
        this.logger.log(
          `Message "${messageId}" already processed (debit). Skipping.`,
        );
        const walletOrm = await txEm.findOne(
          WalletOrmEntity,
          { playerId } as any,
        );
        const currentBalance = walletOrm
          ? (walletOrm as any).balanceCents as bigint
          : 0n;
        return { success: true as const, newBalanceCents: currentBalance };
      }

      // --- Load wallet ---
      const txRepo = new PrismaWalletRepository(txEm as EntityManager);
      const wallet = await txRepo.findByPlayerId(playerId);

      if (!wallet) {
        this.logger.warn(`Wallet not found for player "${playerId}".`);
        return { success: false as const, reason: 'WALLET_NOT_FOUND' as const };
      }

      // --- Domain operation (may throw InsufficientFundsError) ---
      try {
        wallet.debit(amountCents);
      } catch (err) {
        if (err instanceof InsufficientFundsError) {
          this.logger.warn(
            `Insufficient funds for player "${playerId}". ` +
              `Balance: ${wallet.balanceCents}, requested: ${amountCents}`,
          );
          // Business failure — do NOT persist, do NOT throw
          return {
            success: false as const,
            reason: 'INSUFFICIENT_FUNDS' as const,
          };
        }
        throw err;
      }

      // --- Persist wallet + inbox record atomically ---
      await txRepo.save(wallet);

      const inbox = txEm.create(ProcessedEventOrmEntity, {
        messageId,
        eventType,
        processedAt: new Date(),
      } as any);
      txEm.persist(inbox);
      // transactional() auto-flushes at end

      this.logger.log(
        `Debited ${amountCents} cents from player "${playerId}". New balance: ${wallet.balanceCents}`,
      );

      return { success: true as const, newBalanceCents: wallet.balanceCents };
    });
  }
}
