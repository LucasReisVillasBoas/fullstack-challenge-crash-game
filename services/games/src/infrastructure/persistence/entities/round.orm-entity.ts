import { defineEntity, InferEntity } from '@mikro-orm/core';

export const RoundOrmEntity = defineEntity({
  name: 'Round',
  tableName: 'rounds',
  properties: (p) => ({
    id: p.uuid().primary().defaultRaw('gen_random_uuid()'),
    status: p.string().default('WAITING_BETS'),
    crashPoint: p.float().nullable(),
    serverSeed: p.string().nullable(),
    serverSeedHash: p.string(),
    clientSeed: p.string(),
    nonce: p.integer().default(1),
    bettingEndsAt: p.datetime().nullable(),
    startedAt: p.datetime().nullable(),
    crashedAt: p.datetime().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  }),
});

export type RoundOrmEntityType = InferEntity<typeof RoundOrmEntity>;
