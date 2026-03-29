import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqplib from 'amqplib';
import { GameGateway } from '../../../presentation/websocket/game.gateway';

const QUEUE = 'game.balance-debited';

interface BalanceDebitedPayload {
  betId: string;
  playerId: string;
  newBalanceCents: string;
}

/**
 * BalanceDebitedConsumer — listens for wallet.balance.debited events.
 *
 * When the wallet service successfully debits a player's balance,
 * it emits a 'bet:placed' WebSocket event to all connected clients.
 */
@Injectable()
export class BalanceDebitedConsumer implements OnModuleInit {
  private readonly logger = new Logger(BalanceDebitedConsumer.name);

  constructor(
    private readonly configService: ConfigService,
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

      channel.consume(QUEUE, (msg) => {
        if (!msg) return;

        let payload: BalanceDebitedPayload;
        try {
          payload = JSON.parse(msg.content.toString()) as BalanceDebitedPayload;
        } catch {
          this.logger.error('Failed to parse balance-debited message. Discarding.');
          channel.ack(msg);
          return;
        }

        // Emit WebSocket notification to the specific player
        this.gateway.emitToPlayer(payload.playerId, 'wallet:balance-updated', {
          betId: payload.betId,
          newBalanceCents: payload.newBalanceCents,
        });

        channel.ack(msg);
      });
    } catch (err) {
      this.logger.error('Failed to connect BalanceDebitedConsumer to RabbitMQ', err);
    }
  }
}
