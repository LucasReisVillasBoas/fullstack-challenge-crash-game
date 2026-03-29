import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqplib from 'amqplib';

const EXCHANGE = 'wallet.events';
const EXCHANGE_TYPE = 'topic';

/**
 * WalletEventsPublisher — thin adapter that publishes domain events to the
 * wallet.events RabbitMQ topic exchange.
 *
 * All bigint values are serialized as strings in the JSON payload because the
 * JSON standard does not support the BigInt type natively.
 */
@Injectable()
export class WalletEventsPublisher implements OnModuleInit {
  private readonly logger = new Logger(WalletEventsPublisher.name);
  private connection: amqplib.ChannelModel | null = null;
  private channel: amqplib.Channel | null = null;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit(): Promise<void> {
    const url =
      this.configService.get<string>('RABBITMQ_URL') ??
      'amqp://guest:guest@localhost:5672';
    try {
      this.connection = await amqplib.connect(url);
      this.channel = await this.connection.createChannel();
      await this.channel.assertExchange(EXCHANGE, EXCHANGE_TYPE, {
        durable: true,
      });
      this.logger.log(`Connected to RabbitMQ. Exchange "${EXCHANGE}" ready.`);
    } catch (err) {
      this.logger.error('Failed to connect to RabbitMQ for publisher', err);
    }
  }

  /**
   * Publishes a balance.debited event.
   * Routing key: balance.debited
   */
  async publishBalanceDebited(
    betId: string,
    playerId: string,
    newBalanceCents: bigint,
  ): Promise<void> {
    await this.publish('balance.debited', {
      betId,
      playerId,
      newBalanceCents: newBalanceCents.toString(),
    });
  }

  /**
   * Publishes a balance.credited event.
   * Routing key: balance.credited
   */
  async publishBalanceCredited(
    betId: string,
    playerId: string,
    payoutCents: bigint,
    newBalanceCents: bigint,
  ): Promise<void> {
    await this.publish('balance.credited', {
      betId,
      playerId,
      payoutCents: payoutCents.toString(),
      newBalanceCents: newBalanceCents.toString(),
    });
  }

  /**
   * Publishes a debit.failed event.
   * Routing key: debit.failed
   */
  async publishDebitFailed(
    betId: string,
    playerId: string,
    reason: string,
  ): Promise<void> {
    await this.publish('debit.failed', { betId, playerId, reason });
  }

  private async publish(
    routingKey: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    if (!this.channel) {
      this.logger.warn(
        `Cannot publish "${routingKey}": RabbitMQ channel not available.`,
      );
      return;
    }
    const content = Buffer.from(JSON.stringify(payload));
    this.channel.publish(EXCHANGE, routingKey, content, {
      persistent: true,
      contentType: 'application/json',
    });
    this.logger.debug(`Published "${routingKey}": ${JSON.stringify(payload)}`);
  }
}
