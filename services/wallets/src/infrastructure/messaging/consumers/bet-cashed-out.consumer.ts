import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqplib from 'amqplib';
import { CreditWalletUseCase } from '../../../application/use-cases/credit-wallet.use-case';
import { WalletEventsPublisher } from '../wallet-events.publisher';
import { OptimisticLockConflictError } from '../../persistence/wallet.repository.impl';

const QUEUE = 'wallet.bet-cashedout';

interface BetCashedOutPayload {
  betId: string;
  roundId: string;
  playerId: string;
  multiplier: number;
  payoutCents: string;
}

/**
 * BetCashedOutConsumer — listens on the wallet.bet-cashedout queue and
 * delegates to CreditWalletUseCase. Follows the Inbox pattern for
 * idempotency.
 *
 * ACK strategy:
 *   - Technical failure: NACK with requeue=true
 *   - Success: ACK after DB commit
 */
@Injectable()
export class BetCashedOutConsumer implements OnModuleInit {
  private readonly logger = new Logger(BetCashedOutConsumer.name);

  constructor(
    private readonly creditWalletUseCase: CreditWalletUseCase,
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
      // published by the games outbox with routing key 'bet.cashed_out' are routed here.
      await channel.assertExchange('crash-game', 'topic', { durable: true });
      await channel.bindQueue(QUEUE, 'crash-game', 'bet.cashed_out');
      channel.prefetch(1);

      this.logger.log(`Listening on queue "${QUEUE}"`);

      channel.consume(QUEUE, async (msg) => {
        if (!msg) return;

        let payload: BetCashedOutPayload;
        try {
          payload = JSON.parse(msg.content.toString()) as BetCashedOutPayload;
        } catch {
          this.logger.error('Failed to parse bet.cashed_out message. Discarding.');
          channel.ack(msg);
          return;
        }

        const { betId, playerId, payoutCents: payoutStr } = payload;

        // Validate numeric string before converting to bigint
        if (!payoutStr || !/^\d+$/.test(payoutStr)) {
          this.logger.error(
            `Invalid payoutCents "${payoutStr}" in bet.cashed_out for betId "${betId}". Discarding.`,
          );
          channel.ack(msg);
          return;
        }

        const payoutCents = BigInt(payoutStr);
        // Inbox messageId uses betId + ':cashout' to distinguish from the
        // bet.placed debit that used betId alone.
        const messageId = `${betId}:cashout`;

        try {
          const result = await this.creditWalletUseCase.execute({
            playerId,
            amountCents: payoutCents,
            messageId,
            eventType: 'bet.cashedout',
          });

          await this.publisher.publishBalanceCredited(
            betId,
            playerId,
            payoutCents,
            result.newBalanceCents,
          );

          this.logger.log(
            `bet.cashed_out processed: betId="${betId}" player="${playerId}" credit=${payoutCents}`,
          );

          // ACK only after DB commit
          channel.ack(msg);
        } catch (err) {
          if (err instanceof OptimisticLockConflictError) {
            this.logger.warn(
              `Optimistic lock conflict for cashout "${betId}". NACK with requeue.`,
            );
            channel.nack(msg, false, true);
            return;
          }
          this.logger.error(
            `Unexpected error processing bet.cashed_out for betId="${betId}":`,
            err,
          );
          channel.nack(msg, false, true);
        }
      });
    } catch (err) {
      this.logger.error('Failed to connect BetCashedOutConsumer to RabbitMQ', err);
    }
  }
}
