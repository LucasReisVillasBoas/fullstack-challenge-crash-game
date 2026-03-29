import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import { PlaceBetUseCase } from '../../application/use-cases/place-bet.use-case';
import { CashOutUseCase } from '../../application/use-cases/cash-out.use-case';
import { RoundStateService } from '../../application/services/round-state.service';
import { PrismaRoundRepository } from '../../infrastructure/persistence/round.repository.impl';
import { PrismaBetRepository } from '../../infrastructure/persistence/bet.repository.impl';
import { KeycloakJwtGuard } from '../../infrastructure/auth/keycloak-jwt.guard';
import { ProvablyFairService } from '../../domain/provably-fair/provably-fair.service';
import type { AuthenticatedUser } from '../../infrastructure/auth/keycloak-jwt.guard';

class PlaceBetDto {
  @IsString()
  @Matches(/^\d+$/, { message: 'amountCents must be a numeric string' })
  amountCents!: string;
}

interface AuthRequest {
  user: AuthenticatedUser;
}

/**
 * GameController — thin REST layer. Zero business logic.
 * All computations delegate to use cases or repositories.
 */
@ApiTags('games')
@Controller()
export class GameController {
  constructor(
    private readonly placeBetUseCase: PlaceBetUseCase,
    private readonly cashOutUseCase: CashOutUseCase,
    private readonly roundStateService: RoundStateService,
    private readonly roundRepository: PrismaRoundRepository,
    private readonly betRepository: PrismaBetRepository,
    private readonly provablyFair: ProvablyFairService,
  ) {}

  @Get('health')
  @ApiOperation({ summary: 'Health check' })
  health(): { status: string; service: string } {
    return { status: 'ok', service: 'games' };
  }

  // ---------------------------------------------------------------------------
  // Round endpoints
  // ---------------------------------------------------------------------------

  @Get('games/rounds/current')
  @ApiOperation({ summary: 'Get current round state' })
  async getCurrentRound(): Promise<unknown> {
    const state = this.roundStateService.getState();
    if (!state) {
      return { status: 'NO_ROUND', message: 'No active round' };
    }

    const round = await this.roundRepository.findById(state.roundId);
    if (!round) {
      return { status: 'NO_ROUND', message: 'No active round' };
    }

    return {
      roundId: state.roundId,
      status: state.status,
      serverSeedHash: state.serverSeedHash,
      bettingEndsAt: state.bettingEndsAt,
      startTimestamp: state.startTimestamp,
      currentMultiplier: state.currentMultiplier,
      betCount: round.betIds.length,
    };
  }

  @Get('games/rounds/history')
  @ApiOperation({ summary: 'Get crashed rounds history (paginated)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getRoundHistory(
    @Query('page') page = '1',
    @Query('limit') limit = '20',
  ): Promise<unknown> {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

    const { data, total } = await this.roundRepository.findHistory(pageNum, limitNum);

    const items = await Promise.all(
      data.map(async (round) => {
        const raw = await this.roundRepository.findRawById(round.id);
        return {
          roundId: round.id,
          crashPoint: round.crashPoint,
          serverSeedHash: raw?.serverSeedHash ?? '',
          createdAt: round.createdAt,
          crashedAt: round.crashedAt,
        };
      }),
    );

    return {
      data: items,
      total,
      page: pageNum,
      limit: limitNum,
    };
  }

  @Get('games/rounds/:roundId/verify')
  @ApiOperation({ summary: 'Verify provably fair result for a round' })
  async verifyRound(@Param('roundId') roundId: string): Promise<unknown> {
    const raw = await this.roundRepository.findRawById(roundId);
    if (!raw || raw.status !== 'CRASHED') {
      return {
        verified: false,
        message: 'Round not found or not yet crashed',
      };
    }

    const recalculated = this.provablyFair.calculateCrashPoint(
      raw.serverSeed!,
      raw.clientSeed,
      raw.nonce,
    );

    const verified = this.provablyFair.verify(
      raw.serverSeed!,
      raw.clientSeed,
      raw.nonce,
      raw.crashPoint!,
    );

    return {
      roundId,
      serverSeed: raw.serverSeed,
      serverSeedHash: raw.serverSeedHash,
      clientSeed: raw.clientSeed,
      nonce: raw.nonce,
      claimedCrashPoint: raw.crashPoint,
      recalculatedCrashPoint: recalculated,
      verified,
    };
  }

  // ---------------------------------------------------------------------------
  // Bet endpoints
  // ---------------------------------------------------------------------------

  @Get('games/bets/me')
  @UseGuards(KeycloakJwtGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get authenticated player's bets (paginated)" })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getMyBets(
    @Req() req: AuthRequest,
    @Query('page') page = '1',
    @Query('limit') limit = '20',
  ): Promise<unknown> {
    const { playerId } = req.user;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

    const { data, total } = await this.betRepository.findByPlayer(
      playerId,
      pageNum,
      limitNum,
    );

    return {
      data: data.map((bet) => ({
        betId: bet.id,
        roundId: bet.roundId,
        amountCents: bet.amount.value.toString(),
        status: bet.state,
        cashoutMultiplier: bet.cashoutMultiplier,
        payoutCents: bet.payoutCents?.toString() ?? null,
        placedAt: bet.createdAt,
        settledAt: bet.settledAt,
      })),
      total,
      page: pageNum,
      limit: limitNum,
    };
  }

  @Post('games/bet')
  @UseGuards(KeycloakJwtGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Place a bet in the current round' })
  async placeBet(
    @Req() req: AuthRequest,
    @Body() body: PlaceBetDto,
  ): Promise<unknown> {
    const { playerId, username } = req.user;

    const state = this.roundStateService.getState();
    if (!state) {
      return { error: 'No active round' };
    }

    const result = await this.placeBetUseCase.execute({
      playerId,
      username,
      amountCents: BigInt(body.amountCents),
      roundId: state.roundId,
    });

    return {
      betId: result.betId,
      roundId: result.roundId,
      amountCents: result.amountCents.toString(),
    };
  }

  @Post('games/bet/cashout')
  @UseGuards(KeycloakJwtGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cash out the current bet' })
  async cashOut(@Req() req: AuthRequest): Promise<unknown> {
    const { playerId } = req.user;

    const state = this.roundStateService.getState();
    if (!state || state.status !== 'RUNNING') {
      return { error: 'No running round' };
    }

    const result = await this.cashOutUseCase.execute({
      playerId,
      roundId: state.roundId,
    });

    return {
      betId: result.betId,
      multiplier: result.multiplier,
      payoutCents: result.payoutCents.toString(),
    };
  }
}
