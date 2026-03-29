import { create } from 'zustand'

export type RoundStatus = 'WAITING_BETS' | 'RUNNING' | 'CRASHED' | null

export interface Bet {
  betId?: string
  playerId?: string
  username: string
  amountCents: string
  status: string
  cashoutMultiplier?: number
  payoutCents?: string
}

interface GameState {
  roundId: string | null
  status: RoundStatus
  multiplier: number
  startTimestamp: number | null
  serverSeedHash: string | null
  bettingEndsAt: string | null
  bets: Bet[]
  myBetId: string | null
  // Amount of the player's current bet (set from REST response so it's always accurate)
  myBetAmountCents: string | null
}

interface GameActions {
  setRoundState: (state: Partial<GameState>) => void
  updateMultiplier: (value: number) => void
  addBet: (bet: Bet) => void
  updateBetCashout: (betIdOrUsername: string, multiplier: number, payoutCents: string) => void
  setMyBetId: (betId: string | null) => void
  setMyBet: (betId: string, amountCents: string) => void
  markPendingBetsAsLost: () => void
  reset: () => void
}

type GameStore = GameState & GameActions

const initialState: GameState = {
  roundId: null,
  status: null,
  multiplier: 1.0,
  startTimestamp: null,
  serverSeedHash: null,
  bettingEndsAt: null,
  bets: [],
  myBetId: null,
  myBetAmountCents: null,
}

export const useGameStore = create<GameStore>((set) => ({
  ...initialState,

  setRoundState: (state) => set((prev) => ({ ...prev, ...state })),
  updateMultiplier: (value) => set({ multiplier: value }),
  addBet: (bet) => set((prev) => ({ bets: [...prev.bets, bet] })),
  updateBetCashout: (betIdOrUsername, multiplier, payoutCents) =>
    set((prev) => ({
      bets: prev.bets.map((b) =>
        b.betId === betIdOrUsername || b.username === betIdOrUsername
          ? { ...b, status: 'WON', cashoutMultiplier: multiplier, payoutCents }
          : b
      ),
    })),
  setMyBetId: (betId) => set({ myBetId: betId, ...(betId === null ? { myBetAmountCents: null } : {}) }),
  setMyBet: (betId, amountCents) => set({ myBetId: betId, myBetAmountCents: amountCents }),
  markPendingBetsAsLost: () =>
    set((prev) => ({
      bets: prev.bets.map((b) =>
        b.status === 'PENDING' ? { ...b, status: 'LOST' } : b
      ),
    })),
  reset: () => set({ ...initialState }),
}))
