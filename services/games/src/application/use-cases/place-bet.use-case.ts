import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/postgresql';
import { Bet } from '../../domain/bet/bet.entity';
import { BetAmount } from '../../domain/value-objects/bet-amount.vo';
import { PrismaRoundRepository } from '../../infrastructure/persistence/round.repository.impl';
import { BetOrmEntity } from '../../infrastructure/persistence/entities/bet.orm-entity';
import { OutboxOrmEntity } from '../../infrastructure/persistence/entities/outbox.orm-entity';
import { RoundNotAcceptingBetsError } from '../../domain/errors/game.errors';

export interface PlaceBetInput {
  playerId: string;
  username: string;
  amountCents: bigint;
  roundId: string;
  autoCashoutAt?: number;
}

export interface PlaceBetOutput {
  betId: string;
  roundId: string;
  amountCents: bigint;
}

/**
 * PlaceBetUseCase — validates and persists a player's bet in the current round.
 *
 * Orchestrates:
 *   1. Round must be WAITING_BETS
 *   2. Player must not already have a bet in this round
 *   3. BetAmount validated by domain value object
 *   4. Atomic persist: Bet row + outbox event
 */
@Injectable()
export class PlaceBetUseCase {
  constructor(
    private readonly em: EntityManager,
    private readonly roundRepository: PrismaRoundRepository,
  ) {}

  async execute(input: PlaceBetInput): Promise<PlaceBetOutput> {
    const { playerId, amountCents, roundId } = input;

    // Load round domain object
    const round = await this.roundRepository.findById(roundId);
    if (!round) {
      throw new RoundNotAcceptingBetsError(roundId, 'NOT_FOUND');
    }

    // Validate BetAmount — throws InvalidBetAmountError if invalid
    const amount = new BetAmount(amountCents);

    // Create Bet domain object
    const bet = Bet.create(roundId, playerId, amount);

    // Place bet on Round — throws RoundNotAcceptingBetsError or BetAlreadyExistsError
    round.placeBet(bet.id, playerId, amount);

    // Persist atomically: bet + outbox event
    await this.em.transactional(async (txEm) => {
      // Persist Bet
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      txEm.create(BetOrmEntity as any, {
        id: bet.id,
        roundId: bet.roundId,
        playerId: bet.playerId,
        amountCents: bet.amount.value,
        status: bet.state,
        placedAt: bet.createdAt,
      } as any);

      // Outbox event: bet.placed
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      txEm.create(OutboxOrmEntity as any, {
        aggregateType: 'bet',
        aggregateId: bet.id,
        eventType: 'bet.placed',
        payload: {
          betId: bet.id,
          roundId: bet.roundId,
          playerId: bet.playerId,
          amountCents: bet.amount.value.toString(),
        },
      } as any);

      // Clear domain events
      round.pullDomainEvents();
      bet.pullDomainEvents();
    });

    return {
      betId: bet.id,
      roundId: bet.roundId,
      amountCents: bet.amount.value,
    };
  }
}
