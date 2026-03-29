import { useEffect } from 'react'
import { io } from 'socket.io-client'
import { useQueryClient } from '@tanstack/react-query'
import { useGameStore, type Bet } from '../stores/gameStore'

interface RoundCurrentEvent {
  roundId: string
  status: 'WAITING_BETS' | 'RUNNING' | 'CRASHED'
  // WS event uses 'multiplier', REST uses 'currentMultiplier'
  multiplier?: number
  serverSeedHash: string
  bettingEndsAt: string | null
  startTimestamp?: number | null
  bets?: Bet[]
}

// Actual bet:placed payload from backend — no betId, no playerId
interface BetPlacedEvent {
  username: string
  amountCents: string
  status: string
}

interface RoundBettingStartEvent {
  roundId: string
  serverSeedHash: string
  bettingEndsAt: string
}

interface RoundStartEvent {
  startTimestamp: number
}

interface RoundTickEvent {
  multiplier: number
}

interface RoundCrashedEvent {
  // Backend emits crashPoint as a number from the game engine
  crashPoint: number | string
}

interface BetCashedOutEvent {
  // Backend bet:cashedout event does NOT include betId — only username
  username: string
  multiplier: number
  payoutCents: string
}

interface BetCancelledEvent {
  betId: string
  playerId: string
  reason: string
}

export function useGameSocket(): void {
  const queryClient = useQueryClient()
  const { setRoundState, updateMultiplier, addBet, updateBetCashout, markPendingBetsAsLost } = useGameStore()

  useEffect(() => {
    const socket = io(import.meta.env.VITE_WS_URL + '/game', {
      transports: ['websocket'],
    })

    socket.on('round:current', (data: RoundCurrentEvent) => {
      setRoundState({
        roundId: data.roundId,
        status: data.status,
        multiplier: data.multiplier ?? 1.0,
        serverSeedHash: data.serverSeedHash,
        bettingEndsAt: data.bettingEndsAt,
        bets: data.bets ?? [],
      })
    })

    socket.on('round:betting-start', (data: RoundBettingStartEvent) => {
      useGameStore.getState().setMyBetId(null)
      setRoundState({
        roundId: data.roundId,
        status: 'WAITING_BETS',
        multiplier: 1.0,
        serverSeedHash: data.serverSeedHash,
        bettingEndsAt: data.bettingEndsAt,
        bets: [],
      })
      void queryClient.invalidateQueries({ queryKey: ['rounds', 'history'] })
    })

    socket.on('round:start', (data: RoundStartEvent) => {
      setRoundState({ status: 'RUNNING', startTimestamp: data.startTimestamp, multiplier: 1.0 })
    })

    socket.on('round:tick', (data: RoundTickEvent) => {
      updateMultiplier(data.multiplier)
    })

    socket.on('round:crashed', (data: RoundCrashedEvent) => {
      markPendingBetsAsLost()
      const crashPoint = typeof data.crashPoint === 'number'
        ? data.crashPoint
        : parseFloat(data.crashPoint)
      setRoundState({ status: 'CRASHED', multiplier: crashPoint })
      void queryClient.invalidateQueries({ queryKey: ['rounds', 'history'] })
      void queryClient.invalidateQueries({ queryKey: ['wallet', 'me'] })
    })

    socket.on('bet:placed', (data: BetPlacedEvent) => {
      // Backend bet:placed event has no betId or playerId.
      // Synthesize a Bet object using username as the deduplication key.
      const bet: Bet = {
        username: data.username,
        amountCents: data.amountCents,
        status: data.status,
      }
      addBet(bet)
    })

    socket.on('bet:cashedout', (data: BetCashedOutEvent) => {
      // Backend bet:cashedout has no betId — match by username
      updateBetCashout(data.username, data.multiplier, data.payoutCents)
      void queryClient.invalidateQueries({ queryKey: ['wallet', 'me'] })
    })

    socket.on('bet:cancelled', (_data: BetCancelledEvent) => {
      useGameStore.getState().setMyBetId(null)
    })

    return () => {
      socket.disconnect()
    }
  }, [setRoundState, updateMultiplier, addBet, updateBetCashout, markPendingBetsAsLost, queryClient])
}
