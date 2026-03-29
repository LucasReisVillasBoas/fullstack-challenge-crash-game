import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { CrashPoint } from '../../domain/value-objects/crash-point.vo';
import { Multiplier } from '../../domain/value-objects/multiplier.vo';
import { PrismaRoundRepository } from '../../infrastructure/persistence/round.repository.impl';
import { PrismaBetRepository } from '../../infrastructure/persistence/bet.repository.impl';
import { BetOrmEntity } from '../../infrastructure/persistence/entities/bet.orm-entity';
import { RoundOrmEntity } from '../../infrastructure/persistence/entities/round.orm-entity';
import { OutboxOrmEntity } from '../../infrastructure/persistence/entities/outbox.orm-entity';
import { RoundNotRunningError } from '../../domain/errors/game.errors';
import { RoundMapper } from '../../infrastructure/persistence/round.mapper';
import { BetMapper } from '../../infrastructure/persistence/bet.mapper';
import type { RoundOrmEntityType } from '../../infrastructure/persistence/entities/round.orm-entity';
import type { BetOrmEntityType } from '../../infrastructure/persistence/entities/bet.orm-entity';

export interface CrashRoundInput {
  roundId: string;
}

export interface CrashRoundOutput {
  roundId: string;
  crashPoint: number;
  serverSeed: string;
  clientSeed: string;
  nonce: number;
}

/**
 * CrashRoundUseCase — crashes the current round and settles all pending bets as LOST.
 *
 * Orchestrates:
 *   1. Round must be RUNNING
 *   2. All PENDING bets are marked LOST
 *   3. Round transitions to CRASHED (server seed revealed)
 *   4. Atomic persist: Round + Bets + outbox event
 *
 * Uses em.fork() to create a fresh EntityManager context, which is required when
 * called from non-request contexts (e.g., GameEngineService background loop).
 */
@Injectable()
export class CrashRoundUseCase {
  constructor(
    private readonly em: EntityManager,
    private readonly roundRepository: PrismaRoundRepository,
    private readonly betRepository: PrismaBetRepository,
  ) {}

  async execute(input: CrashRoundInput): Promise<CrashRoundOutput> {
    const { roundId } = input;

    // Fork the EntityManager to avoid global context errors when called from
    // non-request contexts (e.g., GameEngineService background loop).
    // Using a forked EM gives us a clean identity map for this operation.
    const em = this.em.fork();

    // Load raw round data inside a transaction (need serverSeed for reveal)
    let roundRaw: RoundOrmEntityType | null = null;
    let round = null;
    let pendingBets = null;

    await em.transactional(async (txEm) => {
      // Load raw ORM entity (with seed fields)
      const rawOrm = await txEm.findOne(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        RoundOrmEntity as any,
        { id: roundId } as any,
      );
      if (!rawOrm) {
        throw new RoundNotRunningError(roundId, 'NOT_FOUND');
      }
      roundRaw = rawOrm as unknown as RoundOrmEntityType;

      // Validate round is RUNNING
      if (roundRaw.status !== 'RUNNING') {
        throw new RoundNotRunningError(roundId, roundRaw.status);
      }

      // Build player-bet map for domain reconstruction
      const betOrms = await txEm.find(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        BetOrmEntity as any,
        { roundId } as any,
      );
      const playerBetMap = new Map<string, string>();
      for (const b of betOrms as unknown as BetOrmEntityType[]) {
        playerBetMap.set(b.playerId, b.id);
      }
      round = RoundMapper.toDomain(roundRaw, playerBetMap);

      // Find all PENDING bets
      const pendingBetOrms = await txEm.find(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        BetOrmEntity as any,
        { roundId, status: 'PENDING' } as any,
      );
      pendingBets = (pendingBetOrms as unknown as BetOrmEntityType[]).map(
        BetMapper.toDomain,
      );

      // Mark all pending bets as LOST (domain command)
      for (const bet of pendingBets) {
        bet.markAsLost();
      }

      // Crash round domain object
      const crashPoint = new CrashPoint(new Multiplier(roundRaw.crashPoint!));
      round.crash(crashPoint);

      const betsLostIds = pendingBets.map((b: { id: string }) => b.id);

      // Update Round — mark crashed, reveal server seed
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      txEm.assign(rawOrm as any, {
        status: 'CRASHED',
        crashedAt: round.crashedAt,
        serverSeed: roundRaw.serverSeed, // Reveal server seed on crash
      } as any);

      // Update all LOST bets
      for (const bet of pendingBets as Array<{ id: string; settledAt: Date | null }>) {
        const betOrm = await txEm.findOne(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          BetOrmEntity as any,
          { id: bet.id } as any,
        );
        if (betOrm) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          txEm.assign(betOrm as any, {
            status: 'LOST',
            cashedOutAt: bet.settledAt,
          } as any);
        }
      }

      // Outbox event: round.crashed
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      txEm.create(OutboxOrmEntity as any, {
        aggregateType: 'round',
        aggregateId: roundId,
        eventType: 'round.crashed',
        payload: {
          roundId,
          crashPoint: roundRaw.crashPoint!.toString(),
          serverSeed: roundRaw.serverSeed!,
          clientSeed: roundRaw.clientSeed,
          betsLost: betsLostIds,
        },
      } as any);

      // Clear domain events
      round.pullDomainEvents();
      for (const bet of pendingBets) {
        bet.pullDomainEvents();
      }
    });

    return {
      roundId,
      crashPoint: roundRaw!.crashPoint!,
      serverSeed: roundRaw!.serverSeed!,
      clientSeed: roundRaw!.clientSeed,
      nonce: roundRaw!.nonce,
    };
  }
}
