import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
} from '@nestjs/websockets';
import { Injectable } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { RoundStateService } from '../../application/services/round-state.service';

/**
 * GameGateway — WebSocket gateway for real-time game events.
 *
 * Server-only emitter: the gateway NEVER receives game actions via WebSocket.
 * All connected clients join the 'game:global' room to receive broadcast events.
 * On connection, the current round state is immediately emitted to the new client.
 *
 * A single shared interval drives multiplier ticks — never per-connection intervals.
 */
@Injectable()
@WebSocketGateway({ cors: { origin: '*' }, namespace: '/game' })
export class GameGateway implements OnGatewayConnection {
  @WebSocketServer()
  server!: Server;

  constructor(private readonly roundStateService: RoundStateService) {}

  handleConnection(client: Socket): void {
    client.join('game:global');
    const state = this.roundStateService.getState();
    if (state) {
      client.emit('round:current', {
        roundId: state.roundId,
        status: state.status,
        multiplier: state.currentMultiplier,
        serverSeedHash: state.serverSeedHash,
        bettingEndsAt: state.bettingEndsAt,
        startTimestamp: state.startTimestamp,
      });
    }
  }

  emitBettingStart(
    roundId: string,
    serverSeedHash: string,
    bettingEndsAt: Date,
  ): void {
    this.server.to('game:global').emit('round:betting-start', {
      roundId,
      serverSeedHash,
      bettingEndsAt,
    });
  }

  emitRoundStart(roundId: string, startTimestamp: number): void {
    this.server.to('game:global').emit('round:start', { roundId, startTimestamp });
  }

  emitTick(multiplier: number, elapsedMs: number): void {
    this.server.to('game:global').emit('round:tick', { multiplier, elapsedMs });
  }

  emitCrashed(
    roundId: string,
    crashPoint: number,
    serverSeed: string,
    clientSeed: string,
    nonce: number,
  ): void {
    this.server.to('game:global').emit('round:crashed', {
      roundId,
      crashPoint,
      serverSeed,
      clientSeed,
      nonce,
    });
  }

  emitBetPlaced(
    username: string,
    amountCents: bigint,
    status: string,
  ): void {
    this.server.to('game:global').emit('bet:placed', {
      username,
      amountCents: amountCents.toString(),
      status,
    });
  }

  emitCashout(
    username: string,
    multiplier: number,
    payoutCents: bigint,
  ): void {
    this.server.to('game:global').emit('bet:cashedout', {
      username,
      multiplier,
      payoutCents: payoutCents.toString(),
    });
  }

  emitToPlayer(playerId: string, event: string, data: unknown): void {
    this.server.to(`player:${playerId}`).emit(event, data);
  }
}
