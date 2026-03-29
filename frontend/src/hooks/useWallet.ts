import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { walletService } from '../services/wallet.service'
import { useAuthStore } from '../stores/authStore'

export function useWallet() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const queryClient = useQueryClient()

  const createMutation = useMutation({
    mutationFn: () => walletService.createWallet(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['wallet', 'me'] })
    },
  })

  return useQuery({
    queryKey: ['wallet', 'me'],
    enabled: isAuthenticated,
    retry: false,
    staleTime: 30_000,
    queryFn: async () => {
      try {
        return await walletService.getMyWallet()
      } catch (err: unknown) {
        const status =
          typeof err === 'object' &&
          err !== null &&
          'response' in err &&
          typeof (err as { response?: { status?: number } }).response?.status === 'number'
            ? (err as { response: { status: number } }).response.status
            : null

        if (status === 404) {
          // Wallet ainda não existe — criar e retornar
          await createMutation.mutateAsync()
          return walletService.getMyWallet()
        }
        throw err
      }
    },
  })
}
