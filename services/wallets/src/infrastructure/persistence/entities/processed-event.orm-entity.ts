import { defineEntity, InferEntity } from '@mikro-orm/core';

export const ProcessedEventOrmEntity = defineEntity({
  name: 'ProcessedEvent',
  tableName: 'processed_events',
  properties: (p) => ({
    messageId: p.string().primary(),
    eventType: p.string(),
    processedAt: p.datetime().defaultRaw('now()'),
  }),
});

export type ProcessedEventOrmEntityType = InferEntity<typeof ProcessedEventOrmEntity>;
