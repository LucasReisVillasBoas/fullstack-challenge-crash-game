import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useAuthStore } from '../stores/authStore'
import { useGameSocket } from '../hooks/useGameSocket'
import { useGameStore } from '../stores/gameStore'
import { usePlaceBet, useCashout } from '../hooks/usePlaceBet'
import { CrashChart } from '../components/CrashChart/CrashChart'
import { BetControls } from '../components/BetControls/BetControls'
import { BetsList } from '../components/BetsList/BetsList'
import { RoundHistory } from '../components/RoundHistory/RoundHistory'
import { PlayerInfo } from '../components/PlayerInfo/PlayerInfo'
import { Toaster } from '../components/ui/Toast'
import { useToast } from '../hooks/useToast'

type TabName = 'game' | 'bets' | 'history'

export function GamePage() {
  const navigate = useNavigate()
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const { status, multiplier, startTimestamp, serverSeedHash } = useGameStore()
  const toast = useToast()
  const [activeTab, setActiveTab] = useState<TabName>('game')

  useEffect(() => {
    if (!isAuthenticated) void navigate({ to: '/login' })
  }, [isAuthenticated, navigate])

  useGameSocket()

  const placeBetMutation = usePlaceBet()
  const cashoutMutation = useCashout()

  async function handleBet(amountCents: bigint) {
    try {
      await placeBetMutation.mutateAsync(amountCents.toString())
      toast.success('Aposta confirmada!')
    } catch (err: unknown) {
      const status =
        typeof err === 'object' &&
        err !== null &&
        'response' in err &&
        typeof (err as { response?: { status?: number } }).response?.status === 'number'
          ? (err as { response: { status: number } }).response.status
          : null

      if (status === 400 || status === 402) {
        toast.error('Saldo insuficiente')
      } else {
        toast.error('Erro ao apostar. Tente novamente.')
      }
    }
  }

  function handleCashout() {
    cashoutMutation.mutate(undefined, {
      onSuccess: () => {
        toast.success('Cash out realizado com sucesso!')
      },
      onError: (error: unknown) => {
        const isAbort =
          error instanceof Error && error.name === 'AbortError'
        toast.error(isAbort ? 'Cash out expirou. Tente novamente.' : 'Erro ao fazer cash out.')
      },
    })
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: 'var(--bg-primary)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top bar */}
      <div
        style={{
          padding: '12px 16px',
          borderBottom: '1px solid rgba(255,255,255,0.05)',
          flexShrink: 0,
        }}
      >
        <PlayerInfo />
      </div>

      {/* Desktop layout */}
      <div
        className="desktop-layout"
        style={{
          display: 'none',
          flex: 1,
          gap: '12px',
          padding: '12px',
          minHeight: 0,
        }}
      >
        {/* Left: BetsList */}
        <div style={{ width: '260px', flexShrink: 0, minHeight: 0 }}>
          <BetsList />
        </div>

        {/* Center: Chart + Controls */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            minHeight: 0,
          }}
        >
          <div style={{ flex: 1, minHeight: '320px' }}>
            <CrashChart
              status={status}
              multiplier={multiplier}
              startTimestamp={startTimestamp}
              serverSeedHash={serverSeedHash}
            />
          </div>
          <div style={{ flexShrink: 0 }}>
            <BetControls
              onBet={handleBet}
              onCashout={handleCashout}
              isLoadingBet={placeBetMutation.isPending}
              isLoadingCashout={cashoutMutation.isPending}
            />
          </div>
        </div>

        {/* Right: RoundHistory */}
        <div style={{ width: '200px', flexShrink: 0, minHeight: 0 }}>
          <RoundHistory />
        </div>
      </div>

      {/* Mobile layout */}
      <div
        className="mobile-layout"
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
        }}
      >
        {/* Tab bar */}
        <div
          style={{
            display: 'flex',
            borderBottom: '1px solid rgba(255,255,255,0.05)',
            flexShrink: 0,
          }}
        >
          {(
            [
              { key: 'game', label: 'Jogo' },
              { key: 'bets', label: 'Apostas' },
              { key: 'history', label: 'Historico' },
            ] as { key: TabName; label: string }[]
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              style={{
                flex: 1,
                padding: '12px',
                background: 'none',
                border: 'none',
                borderBottom: activeTab === tab.key
                  ? '2px solid var(--accent-green)'
                  : '2px solid transparent',
                color: activeTab === tab.key ? 'var(--accent-green)' : 'var(--text-secondary)',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div style={{ flex: 1, padding: '12px', minHeight: 0, overflowY: 'auto' }}>
          {activeTab === 'game' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ height: '280px' }}>
                <CrashChart
                  status={status}
                  multiplier={multiplier}
                  startTimestamp={startTimestamp}
                  serverSeedHash={serverSeedHash}
                />
              </div>
              <BetControls
                onBet={handleBet}
                onCashout={handleCashout}
                isLoadingBet={placeBetMutation.isPending}
                isLoadingCashout={cashoutMutation.isPending}
              />
            </div>
          )}
          {activeTab === 'bets' && (
            <div style={{ height: '100%' }}>
              <BetsList />
            </div>
          )}
          {activeTab === 'history' && (
            <div style={{ height: '100%' }}>
              <RoundHistory />
            </div>
          )}
        </div>
      </div>

      <Toaster />

      {/* Responsive styles */}
      <style>{`
        @media (min-width: 768px) {
          .desktop-layout { display: flex !important; }
          .mobile-layout { display: none !important; }
        }
      `}</style>
    </div>
  )
}
