import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqplib from 'amqplib';

const QUEUE = 'wallet.round-crashed';

interface RoundCrashedPayload {
  roundId: string;
  crashPoint: number;
  betsLost: string[];
}

/**
 * RoundCrashedConsumer — listens on the wallet.round-crashed queue.
 *
 * The debit for each bet was already performed at bet.placed time. This
 * consumer only logs the event for audit/observability purposes — no
 * monetary operation is performed here.
 *
 * Processing is idempotent by design: logging the same roundId twice has no
 * side effects.
 */
@Injectable()
export class RoundCrashedConsumer implements OnModuleInit {
  private readonly logger = new Logger(RoundCrashedConsumer.name);

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit(): Promise<void> {
    const url =
      this.configService.get<string>('RABBITMQ_URL') ??
      'amqp://guest:guest@localhost:5672';
    try {
      const connection = await amqplib.connect(url);
      const channel = await connection.createChannel();
      await channel.assertQueue(QUEUE, { durable: true });
      // Bind the queue to the crash-game topic exchange so that messages
      // published by the games outbox with routing key 'round.crashed' are routed here.
      await channel.assertExchange('crash-game', 'topic', { durable: true });
      await channel.bindQueue(QUEUE, 'crash-game', 'round.crashed');
      channel.prefetch(10);

      this.logger.log(`Listening on queue "${QUEUE}"`);

      channel.consume(QUEUE, (msg) => {
        if (!msg) return;

        try {
          const payload = JSON.parse(
            msg.content.toString(),
          ) as RoundCrashedPayload;

          const { roundId, crashPoint, betsLost } = payload;

          this.logger.log(
            `Round crashed: roundId="${roundId}" crashPoint=${crashPoint} ` +
              `betsLost=[${betsLost.join(', ')}]. ` +
              `Debits were already applied at bet.placed time — no action needed.`,
          );

          // ACK immediately — no DB work needed for this event.
          channel.ack(msg);
        } catch (err) {
          this.logger.error('Failed to process round.crashed message', err);
          // ACK to discard invalid/malformed messages and prevent queue poisoning.
          channel.ack(msg);
        }
      });
    } catch (err) {
      this.logger.error(
        'Failed to connect RoundCrashedConsumer to RabbitMQ',
        err,
      );
    }
  }
}
