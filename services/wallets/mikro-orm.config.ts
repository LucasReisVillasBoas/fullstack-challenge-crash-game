import { defineConfig } from '@mikro-orm/core'
import { PostgreSqlDriver } from '@mikro-orm/postgresql'
import { WalletOrmEntity } from './src/infrastructure/persistence/entities/wallet.orm-entity'
import { ProcessedEventOrmEntity } from './src/infrastructure/persistence/entities/processed-event.orm-entity'

export default defineConfig({
  driver: PostgreSqlDriver,
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  dbName: process.env.DB_NAME ?? 'wallets',
  user: process.env.DB_USER ?? 'wallet_user',
  password: process.env.DB_PASSWORD ?? 'wallet_pass',
  entities: [WalletOrmEntity, ProcessedEventOrmEntity],
  migrations: {
    path: './src/infrastructure/persistence/migrations',
    glob: '!(*.d).{js,ts}',
  },
  discovery: { warnWhenNoEntities: false },
  debug: process.env.NODE_ENV === 'development',
})
