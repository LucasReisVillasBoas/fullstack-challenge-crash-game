import { defineEntity, InferEntity } from '@mikro-orm/core';

export const WalletOrmEntity = defineEntity({
  name: 'Wallet',
  tableName: 'wallets',
  properties: (p) => ({
    id: p.uuid().primary().defaultRaw('gen_random_uuid()'),
    playerId: p.string().unique(),
    balanceCents: p.bigint().default(0),
    version: p.integer().version(),
    createdAt: p.datetime().defaultRaw('now()'),
    updatedAt: p.datetime().defaultRaw('now()').onUpdate(() => new Date()),
  }),
});

export type WalletOrmEntityType = InferEntity<typeof WalletOrmEntity>;
