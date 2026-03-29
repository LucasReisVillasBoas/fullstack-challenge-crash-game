import { defineConfig } from '@mikro-orm/core'
import { PostgreSqlDriver } from '@mikro-orm/postgresql'
import { RoundOrmEntity } from './src/infrastructure/persistence/entities/round.orm-entity'
import { BetOrmEntity } from './src/infrastructure/persistence/entities/bet.orm-entity'
import { OutboxOrmEntity } from './src/infrastructure/persistence/entities/outbox.orm-entity'

export default defineConfig({
  driver: PostgreSqlDriver,
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  dbName: process.env.DB_NAME ?? 'games',
  user: process.env.DB_USER ?? 'game_user',
  password: process.env.DB_PASSWORD ?? 'game_pass',
  entities: [RoundOrmEntity, BetOrmEntity, OutboxOrmEntity],
  migrations: {
    path: './src/infrastructure/persistence/migrations',
    glob: '!(*.d).{js,ts}',
  },
  discovery: { warnWhenNoEntities: false },
  debug: process.env.NODE_ENV === 'development',
})
