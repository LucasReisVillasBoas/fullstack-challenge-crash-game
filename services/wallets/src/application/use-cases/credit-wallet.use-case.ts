import { Injectable, Inject, Logger } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import type { IWalletRepository } from '../../domain/repositories/wallet.repository';
import { WalletNotFoundError } from '../../domain/errors/wallet.errors';
import { PrismaWalletRepository, WALLET_REPOSITORY } from '../../infrastructure/persistence/wallet.repository.impl';
import { ProcessedEventOrmEntity } from '../../infrastructure/persistence/entities/processed-event.orm-entity';
import { WalletOrmEntity } from '../../infrastructure/persistence/entities/wallet.orm-entity';

export interface CreditWalletInput {
  playerId: string;
  amountCents: bigint;
  messageId: string;
  eventType: string;
}

export interface CreditWalletOutput {
  success: true;
  newBalanceCents: bigint;
}

@Injectable()
export class CreditWalletUseCase {
  private readonly logger = new Logger(CreditWalletUseCase.name);

  constructor(
    @Inject(WALLET_REPOSITORY)
    private readonly walletRepository: IWalletRepository,
    private readonly em: EntityManager,
  ) {}

  async execute(input: CreditWalletInput): Promise<CreditWalletOutput> {
    const { playerId, amountCents, messageId, eventType } = input;

    return this.em.transactional(async (txEm) => {
      // --- Inbox check (idempotency) ---
      const alreadyProcessed = await txEm.findOne(
        ProcessedEventOrmEntity,
        { messageId } as any,
      );

      if (alreadyProcessed) {
        this.logger.log(
          `Message "${messageId}" already processed (credit). Skipping.`,
        );
        // Return current balance without re-processing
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
        throw new WalletNotFoundError(playerId);
      }

      // --- Domain operation ---
      wallet.credit(amountCents);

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
        `Credited ${amountCents} cents to player "${playerId}". New balance: ${wallet.balanceCents}`,
      );

      return { success: true as const, newBalanceCents: wallet.balanceCents };
    });
  }
}
