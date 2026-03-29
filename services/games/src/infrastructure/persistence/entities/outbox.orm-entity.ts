import { defineEntity, InferEntity } from '@mikro-orm/core';

export const OutboxOrmEntity = defineEntity({
  name: 'Outbox',
  tableName: 'outbox',
  properties: (p) => ({
    id: p.uuid().primary().defaultRaw('gen_random_uuid()'),
    aggregateType: p.string(),
    aggregateId: p.string(),
    eventType: p.string(),
    payload: p.json<Record<string, unknown>>(),
    publishedAt: p.datetime().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  }),
});

export type OutboxOrmEntityType = InferEntity<typeof OutboxOrmEntity>;
