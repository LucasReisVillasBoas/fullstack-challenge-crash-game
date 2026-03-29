import { Module } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';

// ORM Entities
import { WalletOrmEntity } from './infrastructure/persistence/entities/wallet.orm-entity';
import { ProcessedEventOrmEntity } from './infrastructure/persistence/entities/processed-event.orm-entity';

// Repository
import {
  PrismaWalletRepository,
  WALLET_REPOSITORY,
} from './infrastructure/persistence/wallet.repository.impl';

// Use Cases
import { CreateWalletUseCase } from './application/use-cases/create-wallet.use-case';
import { GetWalletUseCase } from './application/use-cases/get-wallet.use-case';
import { CreditWalletUseCase } from './application/use-cases/credit-wallet.use-case';
import { DebitWalletUseCase } from './application/use-cases/debit-wallet.use-case';

// Messaging
import { WalletEventsPublisher } from './infrastructure/messaging/wallet-events.publisher';
import { BetPlacedConsumer } from './infrastructure/messaging/consumers/bet-placed.consumer';
import { BetCashedOutConsumer } from './infrastructure/messaging/consumers/bet-cashed-out.consumer';
import { RoundCrashedConsumer } from './infrastructure/messaging/consumers/round-crashed.consumer';

// Auth
import { KeycloakJwtGuard } from './infrastructure/auth/keycloak-jwt.guard';

// Controllers
import { WalletController } from './presentation/http/wallet.controller';
import { WalletsController } from './presentation/controllers/wallets.controller';

@Module({
  imports: [
    MikroOrmModule.forFeature([WalletOrmEntity, ProcessedEventOrmEntity]),
  ],
  providers: [
    // Repository — registered under both the class token and the interface symbol
    PrismaWalletRepository,
    {
      provide: WALLET_REPOSITORY,
      useExisting: PrismaWalletRepository,
    },
    // Use Cases
    CreateWalletUseCase,
    GetWalletUseCase,
    CreditWalletUseCase,
    DebitWalletUseCase,
    // Messaging
    WalletEventsPublisher,
    BetPlacedConsumer,
    BetCashedOutConsumer,
    RoundCrashedConsumer,
    // Auth
    KeycloakJwtGuard,
  ],
  controllers: [WalletController, WalletsController],
})
export class WalletModule {}
