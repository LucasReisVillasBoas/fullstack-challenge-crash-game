import { defineEntity, InferEntity } from '@mikro-orm/core';

export const BetOrmEntity = defineEntity({
  name: 'Bet',
  tableName: 'bets',
  properties: (p) => ({
    id: p.uuid().primary().defaultRaw('gen_random_uuid()'),
    roundId: p.string(),
    playerId: p.string(),
    amountCents: p.bigint(),
    status: p.string().default('PENDING'),
    cashoutMultiplier: p.float().nullable(),
    payoutCents: p.bigint().nullable(),
    placedAt: p.datetime().defaultRaw('now()'),
    cashedOutAt: p.datetime().nullable(),
  }),
});

export type BetOrmEntityType = InferEntity<typeof BetOrmEntity>;
