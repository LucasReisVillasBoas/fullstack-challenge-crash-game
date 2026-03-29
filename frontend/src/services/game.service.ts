import { api } from './api'

export interface CurrentRound {
  roundId: string
  status: 'WAITING_BETS' | 'RUNNING' | 'CRASHED'
  serverSeedHash: string
  bettingEndsAt: string | null
  startTimestamp?: number
  currentMultiplier?: number
  betCount?: number
  bets?: RoundBet[]
}

export interface RoundBet {
  betId: string
  playerId: string
  username: string
  amountCents: string
  status: string
  cashoutMultiplier?: number
  payoutCents?: string
}

export interface HistoryRound {
  roundId: string
  crashPoint: number | string
  serverSeed?: string
  serverSeedHash: string
  createdAt: string
  crashedAt?: string
}

export interface PlaceBetResponse {
  betId: string
  roundId: string
  amountCents: string
}

export interface CashoutResponse {
  betId: string
  multiplier: number
  payoutCents: string
}

export interface MyBetsResponse {
  bets: RoundBet[]
  total: number
  page: number
  limit: number
}

export interface HistoryResponse {
  data: HistoryRound[]
  total: number
  page: number
  limit: number
}

export const gameService = {
  getCurrentRound: async (): Promise<CurrentRound> => {
    const res = await api.get<CurrentRound>('/games/rounds/current')
    return res.data
  },

  getHistory: async (page = 1, limit = 20): Promise<HistoryResponse> => {
    const res = await api.get<HistoryResponse>('/games/rounds/history', { params: { page, limit } })
    return res.data
  },

  placeBet: async (amountCents: string): Promise<PlaceBetResponse> => {
    const res = await api.post<PlaceBetResponse>('/games/bet', { amountCents })
    return res.data
  },

  cashout: async (signal?: AbortSignal): Promise<CashoutResponse> => {
    const res = await api.post<CashoutResponse>('/games/bet/cashout', {}, { signal })
    return res.data
  },

  getMyBets: async (page = 1, limit = 20): Promise<MyBetsResponse> => {
    const res = await api.get<MyBetsResponse>('/games/bets/me', { params: { page, limit } })
    return res.data
  },
}
