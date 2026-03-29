import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { Round } from '../../domain/round/round.entity';
import { ProvablyFairService } from '../../domain/provably-fair/provably-fair.service';
import { RoundOrmEntity } from '../../infrastructure/persistence/entities/round.orm-entity';
import { OutboxOrmEntity } from '../../infrastructure/persistence/entities/outbox.orm-entity';

export interface StartRoundOutput {
  roundId: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  crashPoint: number;
  bettingEndsAt: Date;
}

/**
 * StartRoundUseCase — creates a new round in WAITING_BETS state.
 *
 * Orchestrates:
 *   1. Seed generation via ProvablyFairService
 *   2. CrashPoint calculation (provably fair, no Math.random)
 *   3. Round creation in domain
 *   4. Atomic persist: Round row + outbox event in one transaction
 */
@Injectable()
export class StartRoundUseCase {
  constructor(
    private readonly em: EntityManager,
    private readonly provablyFair: ProvablyFairService,
  ) {}

  async execute(opts?: {
    previousServerSeed?: string;
    bettingWindowMs?: number;
  }): Promise<StartRoundOutput> {
    const bettingWindowMs = opts?.bettingWindowMs ?? 10_000;
    const previousServerSeed = opts?.previousServerSeed;

    // Generate seeds — never use Math.random()
    const serverSeed = this.provablyFair.generateServerSeed();
    const serverSeedHash = this.provablyFair.hashServerSeed(serverSeed);
    const clientSeed = this.provablyFair.generateClientSeed(previousServerSeed);
    const nonce = 1;

    // Calculate crash point deterministically
    const crashPoint = this.provablyFair.calculateCrashPoint(
      serverSeed,
      clientSeed,
      nonce,
    );

    const bettingEndsAt = new Date(Date.now() + bettingWindowMs);

    // Create round domain object
    const round = Round.create();

    // Persist round + outbox atomically
    await this.em.transactional(async (txEm) => {
      // Create round row with full seed data
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      txEm.create(RoundOrmEntity as any, {
        id: round.id,
        status: 'WAITING_BETS',
        serverSeed,
        serverSeedHash,
        clientSeed,
        nonce,
        crashPoint,
        bettingEndsAt,
        createdAt: round.createdAt,
      } as any);

      // Outbox event: round.betting_started
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      txEm.create(OutboxOrmEntity as any, {
        aggregateType: 'round',
        aggregateId: round.id,
        eventType: 'round.betting_started',
        payload: {
          roundId: round.id,
          startsAt: Date.now(),
          endsAt: bettingEndsAt.getTime(),
          serverSeedHash,
        },
      } as any);

      // Clear domain events (handled via outbox)
      round.pullDomainEvents();
    });

    return {
      roundId: round.id,
      serverSeedHash,
      clientSeed,
      nonce,
      crashPoint,
      bettingEndsAt,
    };
  }
}
