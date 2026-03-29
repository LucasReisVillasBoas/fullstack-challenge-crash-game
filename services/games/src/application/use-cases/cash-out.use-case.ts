import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { LockMode } from '@mikro-orm/core';
import { Multiplier } from '../../domain/value-objects/multiplier.vo';
import { PrismaRoundRepository } from '../../infrastructure/persistence/round.repository.impl';
import { PrismaBetRepository } from '../../infrastructure/persistence/bet.repository.impl';
import { BetOrmEntity } from '../../infrastructure/persistence/entities/bet.orm-entity';
import { OutboxOrmEntity } from '../../infrastructure/persistence/entities/outbox.orm-entity';
import { RoundStateService } from '../services/round-state.service';
import {
  RoundNotRunningError,
  BetAlreadySettledError,
} from '../../domain/errors/game.errors';

export interface CashOutInput {
  playerId: string;
  roundId: string;
}

export interface CashOutOutput {
  betId: string;
  multiplier: number;
  payoutCents: bigint;
}

/**
 * CashOutUseCase — settles a player's bet at the current multiplier.
 *
 * Orchestrates:
 *   1. Round must be RUNNING
 *   2. Bet must be PENDING
 *   3. Multiplier captured from in-memory RoundStateService
 *   4. Atomic persist with pessimistic lock: Bet update + outbox event
 */
@Injectable()
export class CashOutUseCase {
  constructor(
    private readonly em: EntityManager,
    private readonly roundRepository: PrismaRoundRepository,
    private readonly betRepository: PrismaBetRepository,
    private readonly roundStateService: RoundStateService,
  ) {}

  async execute(input: CashOutInput): Promise<CashOutOutput> {
    const { playerId, roundId } = input;

    // Load round — throws if not found
    const round = await this.roundRepository.findById(roundId);
    if (!round) {
      throw new RoundNotRunningError(roundId, 'NOT_FOUND');
    }

    // Validate round is RUNNING (domain guard)
    round.assertRunningForCashout(playerId);

    // Find player's PENDING bet
    const bet = await this.betRepository.findByRoundAndPlayer(roundId, playerId);
    if (!bet) {
      throw new BetAlreadySettledError('NOT_FOUND', 'NO_BET');
    }

    if (bet.state !== 'PENDING') {
      throw new BetAlreadySettledError(bet.id, bet.state);
    }

    // Capture current multiplier from in-memory state
    const currentMultiplierValue = this.roundStateService.getCurrentMultiplier();
    const multiplier = new Multiplier(currentMultiplierValue);

    // Cashout via domain — calculates payoutCents
    bet.cashOut(multiplier);

    const payoutCents = bet.payoutCents!;

    // Persist atomically with pessimistic lock
    await this.em.transactional(async (txEm) => {
      // Update Bet with pessimistic write lock
      const existingBet = await txEm.findOne(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        BetOrmEntity as any,
        { id: bet.id } as any,
        { lockMode: LockMode.PESSIMISTIC_WRITE } as any,
      );

      if (existingBet) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        txEm.assign(existingBet as any, {
          status: bet.state,
          cashoutMultiplier: bet.cashoutMultiplier,
          payoutCents: payoutCents,
          cashedOutAt: bet.settledAt,
        } as any);
      }

      // Outbox event: bet.cashed_out
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      txEm.create(OutboxOrmEntity as any, {
        aggregateType: 'bet',
        aggregateId: bet.id,
        eventType: 'bet.cashed_out',
        payload: {
          betId: bet.id,
          roundId: bet.roundId,
          playerId: bet.playerId,
          multiplier: multiplier.value.toString(),
          payoutCents: payoutCents.toString(),
        },
      } as any);

      // Clear domain events
      bet.pullDomainEvents();
    });

    return {
      betId: bet.id,
      multiplier: multiplier.value,
      payoutCents,
    };
  }
}
