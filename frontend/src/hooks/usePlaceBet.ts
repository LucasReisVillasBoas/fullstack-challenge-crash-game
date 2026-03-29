import { useMutation, useQueryClient } from '@tanstack/react-query'
import { gameService } from '../services/game.service'
import { useGameStore } from '../stores/gameStore'
import { useAuthStore } from '../stores/authStore'

export function usePlaceBet() {
  const setMyBet = useGameStore((s) => s.setMyBet)
  const addBet = useGameStore((s) => s.addBet)
  const user = useAuthStore((s) => s.user)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (amountCents: string) => gameService.placeBet(amountCents),
    onSuccess: (data, amountCents) => {
      // Persist both betId and amountCents so BetControls can show real-time payout
      setMyBet(data.betId, amountCents)

      // The backend never emits a bet:placed WebSocket event (emitBetPlaced is
      // defined in the gateway but never called from controller or any consumer).
      // As a workaround, inject the player's own bet directly into the store so
      // that BetsList shows it immediately after the REST call succeeds.
      const username = user?.profile?.preferred_username ?? user?.profile?.sub ?? 'Você'
      addBet({
        betId: data.betId,
        username,
        amountCents,
        status: 'PENDING',
      })

      void queryClient.invalidateQueries({ queryKey: ['wallet', 'me'] })
    },
  })
}

export function useCashout() {
  const setMyBetId = useGameStore((s) => s.setMyBetId)
  const updateBetCashout = useGameStore((s) => s.updateBetCashout)
  const myBetId = useGameStore((s) => s.myBetId)
  const user = useAuthStore((s) => s.user)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async () => {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 5000)
      try {
        return await gameService.cashout(controller.signal)
      } finally {
        clearTimeout(timeout)
      }
    },
    onSuccess: (data) => {
      // The backend never emits a bet:cashedout WebSocket event (emitCashout is
      // defined in the gateway but never called). Update the store directly from
      // the REST response so BetsList reflects the cashout immediately.
      const username = user?.profile?.preferred_username ?? user?.profile?.sub ?? ''
      const identifier = myBetId ?? username
      if (identifier) {
        updateBetCashout(identifier, data.multiplier, data.payoutCents)
      }

      setMyBetId(null)
    },
    onError: () => {
      // Do NOT clear myBetId on error — the bet may still be active.
      // isPending returns to false automatically; cursor will reset.
    },
    onSettled: () => {
      // Always invalidate wallet cache after any cashout attempt
      void queryClient.invalidateQueries({ queryKey: ['wallet', 'me'] })
    },
  })
}
