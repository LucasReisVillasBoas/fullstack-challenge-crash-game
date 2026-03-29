import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqplib from 'amqplib';
import { DebitWalletUseCase } from '../../../application/use-cases/debit-wallet.use-case';
import { WalletEventsPublisher } from '../wallet-events.publisher';
import { OptimisticLockConflictError } from '../../persistence/wallet.repository.impl';

const QUEUE = 'wallet.bet-placed';

interface BetPlacedPayload {
  betId: string;
  roundId: string;
  playerId: string;
  amountCents: string;
}

/**
 * BetPlacedConsumer — listens on the wallet.bet-placed queue and delegates
 * to DebitWalletUseCase. Follows the Inbox pattern for idempotency.
 *
 * ACK strategy:
 *   - Technical failure (DB error, optimistic lock): NACK with requeue=true
 *   - Business failure (insufficient funds, wallet not found): ACK + publish debit.failed
 *   - Success: ACK after DB commit
 */
@Injectable()
export class BetPlacedConsumer implements OnModuleInit {
  private readonly logger = new Logger(BetPlacedConsumer.name);

  constructor(
    private readonly debitWalletUseCase: DebitWalletUseCase,
    private readonly publisher: WalletEventsPublisher,
    private readonly configService: ConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    const url =
      this.configService.get<string>('RABBITMQ_URL') ??
      'amqp://guest:guest@localhost:5672';
    try {
      const connection = await amqplib.connect(url);
      const channel = await connection.createChannel();
      await channel.assertQueue(QUEUE, { durable: true });
      // Bind the queue to the crash-game topic exchange so that messages
      // published by the games outbox with routing key 'bet.placed' are routed here.
      await channel.assertExchange('crash-game', 'topic', { durable: true });
      await channel.bindQueue(QUEUE, 'crash-game', 'bet.placed');
      channel.prefetch(1);

      this.logger.log(`Listening on queue "${QUEUE}"`);

      channel.consume(QUEUE, async (msg) => {
        if (!msg) return;

        let payload: BetPlacedPayload;
        try {
          payload = JSON.parse(msg.content.toString()) as BetPlacedPayload;
        } catch {
          this.logger.error('Failed to parse bet.placed message. ACK-ing to discard invalid message.');
          channel.ack(msg);
          return;
        }

        const { betId, playerId, amountCents: amountStr } = payload;

        // Validate numeric string before converting to bigint
        if (!amountStr || !/^\d+$/.test(amountStr)) {
          this.logger.error(
            `Invalid amountCents "${amountStr}" in bet.placed for betId "${betId}". Discarding.`,
          );
          channel.ack(msg);
          return;
        }

        const amountCents = BigInt(amountStr);

        try {
          const result = await this.debitWalletUseCase.execute({
            playerId,
            amountCents,
            messageId: betId,
            eventType: 'bet.placed',
          });

          if (result.success) {
            await this.publisher.publishBalanceDebited(
              betId,
              playerId,
              result.newBalanceCents,
            );
            this.logger.log(
              `bet.placed processed: betId="${betId}" player="${playerId}" debit=${amountCents}`,
            );
          } else {
            // Business failure — ACK the message, publish compensating event
            await this.publisher.publishDebitFailed(
              betId,
              playerId,
              result.reason,
            );
            this.logger.warn(
              `bet.placed debit failed: betId="${betId}" reason="${result.reason}"`,
            );
          }

          // ACK only after DB commit (use case returns only on success)
          channel.ack(msg);
        } catch (err) {
          if (err instanceof OptimisticLockConflictError) {
            this.logger.warn(
              `Optimistic lock conflict for bet "${betId}". NACK with requeue.`,
            );
            channel.nack(msg, false, true);
            return;
          }
          this.logger.error(
            `Unexpected error processing bet.placed for betId="${betId}":`,
            err,
          );
          channel.nack(msg, false, true);
        }
      });
    } catch (err) {
      this.logger.error('Failed to connect BetPlacedConsumer to RabbitMQ', err);
    }
  }
}
