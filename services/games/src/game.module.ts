import { Module } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';

// ORM Entities
import { RoundOrmEntity } from './infrastructure/persistence/entities/round.orm-entity';
import { BetOrmEntity } from './infrastructure/persistence/entities/bet.orm-entity';
import { OutboxOrmEntity } from './infrastructure/persistence/entities/outbox.orm-entity';

// Repositories
import {
  PrismaRoundRepository,
  ROUND_REPOSITORY,
} from './infrastructure/persistence/round.repository.impl';
import {
  PrismaBetRepository,
  BET_REPOSITORY,
} from './infrastructure/persistence/bet.repository.impl';

// Use Cases
import { StartRoundUseCase } from './application/use-cases/start-round.use-case';
import { PlaceBetUseCase } from './application/use-cases/place-bet.use-case';
import { CashOutUseCase } from './application/use-cases/cash-out.use-case';
import { CrashRoundUseCase } from './application/use-cases/crash-round.use-case';

// Application Services
import { RoundStateService } from './application/services/round-state.service';
import { GameEngineService } from './application/services/game-engine.service';

// Infrastructure - Messaging
import { OutboxPublisherService } from './infrastructure/messaging/outbox-publisher.service';
import { BalanceDebitedConsumer } from './infrastructure/messaging/consumers/balance-debited.consumer';
import { DebitFailedConsumer } from './infrastructure/messaging/consumers/debit-failed.consumer';

// Infrastructure - Auth
import { KeycloakJwtGuard } from './infrastructure/auth/keycloak-jwt.guard';

// Presentation
import { GameGateway } from './presentation/websocket/game.gateway';
import { GameController } from './presentation/http/game.controller';

// Domain
import { ProvablyFairService } from './domain/provably-fair/provably-fair.service';

@Module({
  imports: [
    MikroOrmModule.forFeature([RoundOrmEntity, BetOrmEntity, OutboxOrmEntity]),
  ],
  providers: [
    // Domain Services
    ProvablyFairService,

    // Repositories — registered under both class token and interface symbol
    PrismaRoundRepository,
    {
      provide: ROUND_REPOSITORY,
      useExisting: PrismaRoundRepository,
    },
    PrismaBetRepository,
    {
      provide: BET_REPOSITORY,
      useExisting: PrismaBetRepository,
    },

    // Use Cases
    StartRoundUseCase,
    PlaceBetUseCase,
    CashOutUseCase,
    CrashRoundUseCase,

    // Application Services
    RoundStateService,
    GameEngineService,

    // Infrastructure - Messaging
    OutboxPublisherService,
    BalanceDebitedConsumer,
    DebitFailedConsumer,

    // Infrastructure - Auth
    KeycloakJwtGuard,

    // Presentation - WebSocket
    GameGateway,
  ],
  controllers: [GameController],
})
export class GameModule {}
