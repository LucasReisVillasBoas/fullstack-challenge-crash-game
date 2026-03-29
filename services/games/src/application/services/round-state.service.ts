import { Injectable } from '@nestjs/common';
import type { RoundState } from '../../domain/round/round.types';

export interface RoundStateSnapshot {
  roundId: string;
  status: RoundState;
  crashPoint: number;
  serverSeedHash: string;
  startTimestamp: number | null;
  currentMultiplier: number;
  bettingEndsAt: Date | null;
}

/**
 * RoundStateService — singleton in-memory store for the current round's
 * live state. Shared across all connected WebSocket clients.
 *
 * All connected clients read from the same instance, guaranteeing no
 * per-connection state divergence.
 */
@Injectable()
export class RoundStateService {
  private state: RoundStateSnapshot | null = null;

  setState(state: RoundStateSnapshot): void {
    this.state = state;
  }

  getState(): RoundStateSnapshot | null {
    return this.state;
  }

  getCurrentMultiplier(): number {
    return this.state?.currentMultiplier ?? 1.0;
  }

  setMultiplier(multiplier: number): void {
    if (this.state) {
      this.state.currentMultiplier = multiplier;
    }
  }
}
