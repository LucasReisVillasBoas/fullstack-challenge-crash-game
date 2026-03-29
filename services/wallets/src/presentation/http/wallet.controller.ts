import {
  Controller,
  Get,
  Post,
  Body,
  Req,
  Res,
  HttpStatus,
  UseGuards,
  Logger,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { KeycloakJwtGuard, AuthenticatedUser } from '../../infrastructure/auth/keycloak-jwt.guard';
import { CreateWalletUseCase } from '../../application/use-cases/create-wallet.use-case';
import { GetWalletUseCase } from '../../application/use-cases/get-wallet.use-case';
import { CreditWalletUseCase } from '../../application/use-cases/credit-wallet.use-case';
import { WalletNotFoundError } from '../../domain/errors/wallet.errors';
import { WalletSnapshot } from '../../domain/wallet/wallet.types';

interface WalletResponseDto {
  walletId: string;
  playerId: string;
  balanceCents: string;
  balanceFormatted: string;
}

function formatBalance(balanceCents: bigint): string {
  return `R$ ${(Number(balanceCents) / 100).toFixed(2).replace('.', ',')}`;
}

function toResponseDto(snapshot: WalletSnapshot): WalletResponseDto {
  return {
    walletId: snapshot.id,
    playerId: snapshot.playerId,
    balanceCents: snapshot.balanceCents.toString(),
    balanceFormatted: formatBalance(snapshot.balanceCents),
  };
}

@ApiTags('wallets')
@Controller('wallets')
export class WalletController {
  private readonly logger = new Logger(WalletController.name);

  constructor(
    private readonly createWalletUseCase: CreateWalletUseCase,
    private readonly getWalletUseCase: GetWalletUseCase,
    private readonly creditWalletUseCase: CreditWalletUseCase,
  ) {}

  /**
   * POST /wallets
   * Creates a new wallet for the authenticated player.
   * Idempotent — returns 200 if already exists, 201 if newly created.
   */
  @Post()
  @UseGuards(KeycloakJwtGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Create or retrieve wallet for authenticated player',
  })
  @ApiResponse({ status: 201, description: 'Wallet created.' })
  @ApiResponse({ status: 200, description: 'Wallet already exists.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  async createWallet(
    @Req() req: { user: AuthenticatedUser },
    @Res() res: { status: (c: number) => { json: (body: unknown) => void } },
  ): Promise<void> {
    const playerId = req.user.playerId;
    const result = await this.createWalletUseCase.execute(playerId);
    const status = result.created ? HttpStatus.CREATED : HttpStatus.OK;
    res.status(status).json(toResponseDto(result));
  }

  /**
   * GET /wallets/me
   * Returns the wallet of the authenticated player.
   */
  @Get('me')
  @UseGuards(KeycloakJwtGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get wallet for authenticated player' })
  @ApiResponse({ status: 200, description: 'Wallet found.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Wallet not found.' })
  async getMyWallet(
    @Req() req: { user: AuthenticatedUser },
    @Res() res: { status: (c: number) => { json: (body: unknown) => void } },
  ): Promise<void> {
    const playerId = req.user.playerId;
    try {
      const snapshot = await this.getWalletUseCase.execute(playerId);
      res.status(HttpStatus.OK).json(toResponseDto(snapshot));
    } catch (err) {
      if (err instanceof WalletNotFoundError) {
        throw new NotFoundException(err.message);
      }
      throw err;
    }
  }

  /**
   * POST /wallets/seed
   * Dev-only: credits a fixed amount to the given player's wallet.
   * Disabled in production. Idempotent via inbox messageId.
   */
  @Post('seed')
  @ApiOperation({ summary: '[Dev only] Seed initial balance for a player' })
  @ApiResponse({ status: 200, description: 'Balance seeded.' })
  @ApiResponse({ status: 403, description: 'Not available in production.' })
  async seedWallet(
    @Body() body: { playerId: string; amountCents: string },
    @Res() res: { status: (c: number) => { json: (body: unknown) => void } },
  ): Promise<void> {
    if (process.env.SEED_ENABLED !== 'true') {
      throw new ForbiddenException('Seed endpoint is disabled in this environment.');
    }

    const { playerId, amountCents } = body;
    const result = await this.creditWalletUseCase.execute({
      playerId,
      amountCents: BigInt(amountCents),
      messageId: `seed-${playerId}`,
      eventType: 'wallet.seeded',
    });

    res.status(HttpStatus.OK).json({
      playerId,
      newBalanceCents: result.newBalanceCents.toString(),
    });
  }
}
