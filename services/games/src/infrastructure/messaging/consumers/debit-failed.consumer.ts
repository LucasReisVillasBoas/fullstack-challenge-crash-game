import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EntityManager } from '@mikro-orm/postgresql';
import * as amqplib from 'amqplib';
import { BetOrmEntity } from '../../persistence/entities/bet.orm-entity';
import { GameGateway } from '../../../presentation/websocket/game.gateway';

const QUEUE = 'game.debit-failed';

interface DebitFailedPayload {
  betId: string;
  playerId: string;
  reason: string;
}

/**
 * DebitFailedConsumer — listens for wallet debit failure events.
 *
 * When the wallet service cannot debit a player's balance,
 * the bet is cancelled and the player is notified via WebSocket.
 */
@Injectable()
export class DebitFailedConsumer implements OnModuleInit {
  private readonly logger = new Logger(DebitFailedConsumer.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly em: EntityManager,
    private readonly gateway: GameGateway,
  ) {}

  async onModuleInit(): Promise<void> {
    const url =
      this.configService.get<string>('RABBITMQ_URL') ??
      'amqp://guest:guest@localhost:5672';

    try {
      const connection = await amqplib.connect(url);
      const channel = await connection.createChannel();
      await channel.assertQueue(QUEUE, { durable: true });
      channel.prefetch(1);

      this.logger.log(`Listening on queue "${QUEUE}"`);

      channel.consume(QUEUE, async (msg) => {
        if (!msg) return;

        let payload: DebitFailedPayload;
        try {
          payload = JSON.parse(msg.content.toString()) as DebitFailedPayload;
        } catch {
          this.logger.error('Failed to parse debit-failed message. Discarding.');
          channel.ack(msg);
          return;
        }

        const { betId, playerId, reason } = payload;

        try {
          // Cancel the bet in DB
          const forkedEm = this.em.fork();
          const existing = await forkedEm.findOne(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            BetOrmEntity as any,
            { id: betId } as any,
          );

          if (existing) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            forkedEm.assign(existing as any, { status: 'CANCELLED' } as any);
            await forkedEm.flush();
          }

          // Notify player via WebSocket
          this.gateway.emitToPlayer(playerId, 'wallet:error', { reason });

          this.logger.warn(`Bet "${betId}" cancelled for player "${playerId}": ${reason}`);
          channel.ack(msg);
        } catch (err) {
          this.logger.error(`Failed to cancel bet "${betId}"`, err);
          channel.nack(msg, false, true);
        }
      });
    } catch (err) {
      this.logger.error('Failed to connect DebitFailedConsumer to RabbitMQ', err);
    }
  }
}
