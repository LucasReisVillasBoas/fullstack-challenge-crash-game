import { useGameStore } from '../../stores/gameStore'
import { formatMoney, formatMultiplier } from '../../lib/money'

function StatusDot({ status }: { status: string }) {
  if (status === 'PENDING') {
    return (
      <span
        style={{
          display: 'inline-block',
          width: '8px',
          height: '8px',
          borderRadius: '50%',
          backgroundColor: '#F59E0B',
          flexShrink: 0,
          animation: 'pulse 1.5s ease-in-out infinite',
        }}
      />
    )
  }
  return null
}

export function BetsList() {
  const bets = useGameStore((s) => s.bets)

  const displayBets = bets.slice(-50).reverse()

  return (
    <div
      style={{
        backgroundColor: 'var(--bg-card)',
        borderRadius: '12px',
        padding: '12px',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
      }}
    >
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.3; }
        }
        @keyframes slideIn {
          from { transform: translateY(-8px); opacity: 0; }
          to   { transform: translateY(0);   opacity: 1; }
        }
        .bet-row-enter {
          animation: slideIn 0.2s ease-out;
        }
      `}</style>

      <div
        style={{
          fontSize: '12px',
          fontWeight: 700,
          color: 'var(--text-secondary)',
          marginBottom: '8px',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
        }}
      >
        Apostas ({bets.length})
      </div>

      {/* Header row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr auto auto',
          gap: '8px',
          padding: '4px 0',
          borderBottom: '1px solid rgba(255,255,255,0.05)',
          marginBottom: '4px',
        }}
      >
        <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Jogador</span>
        <span style={{ fontSize: '11px', color: 'var(--text-secondary)', textAlign: 'right' }}>
          Valor
        </span>
        <span style={{ fontSize: '11px', color: 'var(--text-secondary)', textAlign: 'right' }}>
          Status
        </span>
      </div>

      <div style={{ overflowY: 'auto', flex: 1 }}>
        {displayBets.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              color: 'var(--text-secondary)',
              fontSize: '13px',
              marginTop: '16px',
            }}
          >
            Nenhuma aposta ainda
          </div>
        ) : (
          displayBets.map((bet, index) => {
            const isWon = bet.status === 'WON'
            const isLost = bet.status === 'LOST'
            const isCancelled = bet.status === 'CANCELLED'
            const isPending = bet.status === 'PENDING'

            let statusEl: React.ReactNode
            if (isPending) {
              statusEl = <StatusDot status="PENDING" />
            } else if (isWon) {
              statusEl = (
                <span style={{ color: '#00FF88', fontSize: '12px', fontFamily: 'monospace', fontWeight: 700 }}>
                  {bet.cashoutMultiplier !== undefined
                    ? formatMultiplier(bet.cashoutMultiplier)
                    : ''}
                </span>
              )
            } else if (isLost) {
              statusEl = (
                <span style={{ color: '#EF4444', fontSize: '11px' }}>perdeu</span>
              )
            } else if (isCancelled) {
              statusEl = (
                <span style={{ color: 'var(--text-secondary)', fontSize: '11px' }}>cancelada</span>
              )
            } else {
              statusEl = null
            }

            // betId may be absent for bets arriving via WS (backend doesn't send it)
            const rowKey = bet.betId ?? `${bet.username}-${index}`

            return (
              <div
                key={rowKey}
                className="bet-row-enter"
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr auto auto',
                  gap: '8px',
                  alignItems: 'center',
                  padding: '5px 0',
                  borderBottom: '1px solid rgba(255,255,255,0.03)',
                }}
              >
                {/* Username */}
                <span
                  style={{
                    fontSize: '13px',
                    color: 'var(--text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {bet.username}
                </span>

                {/* Amount */}
                <span
                  style={{
                    fontSize: '12px',
                    fontFamily: 'monospace',
                    color: 'var(--text-secondary)',
                    textAlign: 'right',
                    textDecoration: isLost ? 'line-through' : 'none',
                  }}
                >
                  {isWon && bet.payoutCents !== undefined
                    ? formatMoney(bet.payoutCents)
                    : formatMoney(bet.amountCents)}
                </span>

                {/* Status */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    minWidth: '48px',
                  }}
                >
                  {statusEl}
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
