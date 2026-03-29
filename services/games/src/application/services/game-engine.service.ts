import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EntityManager } from '@mikro-orm/postgresql';
import { StartRoundUseCase } from '../use-cases/start-round.use-case';
import { CrashRoundUseCase } from '../use-cases/crash-round.use-case';
import { RoundStateService } from './round-state.service';
import { GameGateway } from '../../presentation/websocket/game.gateway';
import { PrismaRoundRepository } from '../../infrastructure/persistence/round.repository.impl';
import { OutboxOrmEntity } from '../../infrastructure/persistence/entities/outbox.orm-entity';
import { RoundOrmEntity } from '../../infrastructure/persistence/entities/round.orm-entity';

/**
 * Canonical multiplier formula — do not alter.
 * multiplier = floor(e^(0.00006 * elapsed) * 100) / 100
 */
function getCurrentMultiplier(startedAt: number): number {
  const elapsed = Date.now() - startedAt;
  const multiplier = Math.pow(Math.E, 0.00006 * elapsed);
  return Math.floor(multiplier * 100) / 100;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * GameEngineService — orchestrates the automatic game loop.
 *
 * Loop:
 *   1. StartRoundUseCase → WAITING_BETS
 *   2. Emit betting-start via WebSocket
 *   3. Wait betting window (default 10s)
 *   4. Transition to RUNNING → publish round.running to outbox
 *   5. Every 100ms: compute multiplier, emit round:tick; crash when multiplier >= crashPoint
 *   6. CrashRoundUseCase → emit round:crashed
 *   7. Wait restart delay (3s)
 *   8. Repeat
 *
 * Error handling: on any cycle error, log + wait 3s before restarting.
 */
@Injectable()
export class GameEngineService implements OnApplicationBootstrap {
  private readonly logger = new Logger(GameEngineService.name);
  private readonly bettingWindowMs: number;
  private readonly restartDelayMs = 3_000;
  private previousServerSeed: string | undefined;

  constructor(
    private readonly em: EntityManager,
    private readonly startRoundUseCase: StartRoundUseCase,
    private readonly crashRoundUseCase: CrashRoundUseCase,
    private readonly roundStateService: RoundStateService,
    private readonly gateway: GameGateway,
    private readonly roundRepository: PrismaRoundRepository,
    private readonly configService: ConfigService,
  ) {
    this.bettingWindowMs = Number(
      this.configService.get<string>('BETTING_WINDOW_MS') ?? '10000',
    );
  }

  onApplicationBootstrap(): void {
    // Start loop without blocking bootstrap
    setImmediate(() => void this.runLoop());
  }

  private async runLoop(): Promise<void> {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      try {
        await this.runOneCycle();
      } catch (err) {
        this.logger.error('Game cycle failed, restarting in 3s', err);
        await sleep(this.restartDelayMs);
      }
    }
  }

  private async runOneCycle(): Promise<void> {
    // 1. Start round (WAITING_BETS)
    const startOutput = await this.startRoundUseCase.execute({
      previousServerSeed: this.previousServerSeed,
      bettingWindowMs: this.bettingWindowMs,
    });

    const { roundId, serverSeedHash, crashPoint, bettingEndsAt, clientSeed, nonce } = startOutput;

    this.roundStateService.setState({
      roundId,
      status: 'WAITING_BETS',
      crashPoint,
      serverSeedHash,
      startTimestamp: null,
      currentMultiplier: 1.0,
      bettingEndsAt,
    });

    // 2. Emit betting start via WebSocket
    this.gateway.emitBettingStart(roundId, serverSeedHash, bettingEndsAt);
    this.logger.log(`Round ${roundId} WAITING_BETS — crash @${crashPoint}x`);

    // 3. Await betting window
    await sleep(this.bettingWindowMs);

    // 4. Transition to RUNNING
    const startTimestamp = Date.now();

    await this.em.transactional(async (txEm) => {
      // Update round status to RUNNING
      const roundOrm = await txEm.findOne(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        RoundOrmEntity as any,
        { id: roundId } as any,
      );
      if (roundOrm) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        txEm.assign(roundOrm as any, { status: 'RUNNING', startedAt: new Date() } as any);
      }

      // Outbox: round.running
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      txEm.create(OutboxOrmEntity as any, {
        aggregateType: 'round',
        aggregateId: roundId,
        eventType: 'round.running',
        payload: { roundId, startedAt: startTimestamp },
      } as any);
    });

    this.roundStateService.setState({
      ...this.roundStateService.getState()!,
      status: 'RUNNING',
      startTimestamp,
    });

    this.gateway.emitRoundStart(roundId, startTimestamp);
    this.logger.log(`Round ${roundId} RUNNING`);

    // 5. Multiplier tick loop (single shared 100ms interval)
    await new Promise<void>((resolve) => {
      const interval = setInterval(() => {
        const multiplier = getCurrentMultiplier(startTimestamp);
        this.roundStateService.setMultiplier(multiplier);
        const elapsed = Date.now() - startTimestamp;
        this.gateway.emitTick(multiplier, elapsed);

        if (multiplier >= crashPoint) {
          clearInterval(interval);
          resolve();
        }
      }, 100);
    });

    // 6. Crash the round
    const result = await this.crashRoundUseCase.execute({ roundId });
    this.logger.log(`Round ${roundId} CRASHED at ${result.crashPoint}x`);

    this.roundStateService.setState({
      ...this.roundStateService.getState()!,
      status: 'CRASHED',
      currentMultiplier: result.crashPoint,
    });

    this.gateway.emitCrashed(
      result.roundId,
      result.crashPoint,
      result.serverSeed,
      result.clientSeed,
      result.nonce,
    );

    // Store serverSeed for next round's clientSeed derivation (hash chain)
    this.previousServerSeed = result.serverSeed;

    // 7. Await restart delay
    await sleep(this.restartDelayMs);
  }
}
