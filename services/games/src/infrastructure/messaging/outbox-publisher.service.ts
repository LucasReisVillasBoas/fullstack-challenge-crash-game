import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EntityManager } from '@mikro-orm/postgresql';
import * as amqplib from 'amqplib';
import { OutboxOrmEntity } from '../persistence/entities/outbox.orm-entity';
import type { OutboxOrmEntityType } from '../persistence/entities/outbox.orm-entity';

const EXCHANGE = 'crash-game';
const EXCHANGE_TYPE = 'topic';
const POLL_INTERVAL_MS = 500;
const BATCH_SIZE = 50;

/**
 * OutboxPublisherService — polls the outbox table every 500ms and publishes
 * unpublished events to RabbitMQ.
 *
 * Guarantees at-least-once delivery: events saved to the outbox in the same
 * DB transaction as entity mutations will eventually be published even if the
 * broker was temporarily unavailable.
 *
 * Uses a lazy AMQP connection — connects only when there are messages to publish.
 */
@Injectable()
export class OutboxPublisherService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OutboxPublisherService.name);
  private connection: amqplib.ChannelModel | null = null;
  private channel: amqplib.Channel | null = null;
  private intervalHandle: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly configService: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    this.intervalHandle = setInterval(() => {
      void this.pollAndPublish();
    }, POLL_INTERVAL_MS);
    this.logger.log(`Outbox poller started (every ${POLL_INTERVAL_MS}ms)`);
  }

  onApplicationShutdown(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
    }
    void this.connection?.close();
    this.logger.log('Outbox poller stopped');
  }

  private async pollAndPublish(): Promise<void> {
    try {
      const forkedEm = this.em.fork();

      const unpublished = await forkedEm.find(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        OutboxOrmEntity as any,
        { publishedAt: null } as any,
        { orderBy: { createdAt: 'ASC' }, limit: BATCH_SIZE } as any,
      );

      if (unpublished.length === 0) return;

      const channel = await this.getChannel();
      if (!channel) {
        this.logger.warn('No RabbitMQ channel available. Skipping batch.');
        return;
      }

      const publishedIds: string[] = [];

      for (const event of unpublished as unknown as OutboxOrmEntityType[]) {
        try {
          const content = Buffer.from(JSON.stringify(event.payload));
          channel.publish(EXCHANGE, event.eventType, content, {
            persistent: true,
            contentType: 'application/json',
          });
          publishedIds.push(event.id);
        } catch (err) {
          this.logger.error(`Failed to publish event ${event.id} (${event.eventType})`, err);
        }
      }

      if (publishedIds.length > 0) {
        await forkedEm.nativeUpdate(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          OutboxOrmEntity as any,
          { id: { $in: publishedIds } } as any,
          { publishedAt: new Date() } as any,
        );
        this.logger.debug(`Published ${publishedIds.length} outbox events`);
      }
    } catch (err) {
      this.logger.error('Outbox poll cycle failed', err);
    }
  }

  private async getChannel(): Promise<amqplib.Channel | null> {
    if (this.channel) return this.channel;

    try {
      const url =
        this.configService.get<string>('RABBITMQ_URL') ??
        'amqp://guest:guest@localhost:5672';

      this.connection = await amqplib.connect(url);
      this.channel = await this.connection.createChannel();
      await this.channel.assertExchange(EXCHANGE, EXCHANGE_TYPE, {
        durable: true,
      });

      this.connection.on('error', (err: Error) => {
        this.logger.error('RabbitMQ connection error', err);
        this.connection = null;
        this.channel = null;
      });

      this.connection.on('close', () => {
        this.logger.warn('RabbitMQ connection closed');
        this.connection = null;
        this.channel = null;
      });

      this.logger.log(`Connected to RabbitMQ. Exchange "${EXCHANGE}" ready.`);
      return this.channel;
    } catch (err) {
      this.logger.error('Failed to connect to RabbitMQ', err);
      return null;
    }
  }
}
