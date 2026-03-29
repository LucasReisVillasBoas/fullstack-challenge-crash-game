import { useQuery } from '@tanstack/react-query'
import { gameService } from '../../services/game.service'
import { formatMultiplier } from '../../lib/money'

interface BadgeStyle {
  backgroundColor: string
  color: string
  boxShadow?: string
}

function getBadgeStyle(crashPoint: number): BadgeStyle {
  if (crashPoint < 1.5) {
    return { backgroundColor: '#7F1D1D', color: '#FCA5A5' }
  } else if (crashPoint < 2) {
    return { backgroundColor: '#7C2D12', color: '#FED7AA' }
  } else if (crashPoint < 5) {
    return { backgroundColor: '#713F12', color: '#FEF08A' }
  } else if (crashPoint < 10) {
    return { backgroundColor: '#14532D', color: '#86EFAC' }
  } else {
    return {
      backgroundColor: '#052E16',
      color: '#00FF88',
      boxShadow: '0 0 8px #00FF88',
    }
  }
}

export function RoundHistory() {
  const { data, isLoading } = useQuery({
    queryKey: ['rounds', 'history'],
    queryFn: () => gameService.getHistory(1, 20),
  })

  return (
    <div
      style={{
        backgroundColor: 'var(--bg-card)',
        borderRadius: '12px',
        padding: '12px',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
      }}
    >
      <div
        style={{
          fontSize: '12px',
          fontWeight: 700,
          color: 'var(--text-secondary)',
          marginBottom: '10px',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
        }}
      >
        Historico
      </div>

      {isLoading ? (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '6px',
          }}
        >
          {Array.from({ length: 10 }).map((_, i) => (
            <div
              key={i}
              style={{
                width: '44px',
                height: '24px',
                backgroundColor: 'rgba(255,255,255,0.05)',
                borderRadius: '6px',
                animation: 'pulse 1.5s ease-in-out infinite',
              }}
            />
          ))}
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '6px',
            overflowY: 'auto',
            flex: 1,
            alignContent: 'flex-start',
          }}
        >
          {(data?.data ?? []).map((round) => {
            const cp = typeof round.crashPoint === 'number'
              ? round.crashPoint
              : parseFloat(round.crashPoint)
            const style = getBadgeStyle(cp)
            return (
              <span
                key={round.roundId}
                title={`Round ${round.roundId.slice(0, 8)}`}
                style={{
                  ...style,
                  padding: '3px 7px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontFamily: 'monospace',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  cursor: 'default',
                  transition: 'opacity 0.2s',
                }}
              >
                {formatMultiplier(cp)}
              </span>
            )
          })}
          {!(data?.data ?? []).length && (
            <span style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
              Sem historico ainda
            </span>
          )}
        </div>
      )}
    </div>
  )
}
