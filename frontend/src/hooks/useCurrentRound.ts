import { useQuery } from '@tanstack/react-query'
import { gameService } from '../services/game.service'

export function useCurrentRound() {
  return useQuery({
    queryKey: ['rounds', 'current'],
    queryFn: gameService.getCurrentRound,
    staleTime: 5_000,
  })
}
