import { api } from './api'

export interface WalletInfo {
  walletId: string
  playerId: string
  balanceCents: string
  balanceFormatted: string
}

export const walletService = {
  getMyWallet: async (): Promise<WalletInfo> => {
    const res = await api.get<WalletInfo>('/wallets/me')
    return res.data
  },

  createWallet: async (): Promise<WalletInfo> => {
    const res = await api.post<WalletInfo>('/wallets')
    return res.data
  },
}
