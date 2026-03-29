import { useAuthStore } from '../../stores/authStore'
import { useWallet } from '../../hooks/useWallet'
import { formatMoney } from '../../lib/money'
import { logout } from '../../lib/auth'

function Skeleton({ width, height }: { width: string; height: string }) {
  return (
    <div
      style={{
        width,
        height,
        backgroundColor: 'rgba(255,255,255,0.08)',
        borderRadius: '4px',
        animation: 'pulse 1.5s ease-in-out infinite',
      }}
    />
  )
}

export function PlayerInfo() {
  const user = useAuthStore((s) => s.user)
  const { data: wallet, isLoading } = useWallet()

  const username = user?.profile.preferred_username as string | undefined

  return (
    <div
      style={{
        backgroundColor: 'var(--bg-card)',
        borderRadius: '12px',
        padding: '12px 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
      }}
    >
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
      `}</style>

      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        {/* Avatar */}
        <div
          style={{
            width: '36px',
            height: '36px',
            borderRadius: '50%',
            backgroundColor: 'var(--accent-purple)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#FFFFFF',
            fontWeight: 700,
            fontSize: '14px',
            flexShrink: 0,
          }}
        >
          {username ? username.charAt(0).toUpperCase() : '?'}
        </div>

        {/* Username + balance */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          {username ? (
            <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '14px' }}>
              {username}
            </span>
          ) : (
            <Skeleton width="80px" height="14px" />
          )}
          {isLoading ? (
            <Skeleton width="64px" height="12px" />
          ) : wallet ? (
            <span
              style={{
                color: 'var(--accent-green)',
                fontSize: '13px',
                fontFamily: 'monospace',
                fontWeight: 700,
              }}
            >
              {formatMoney(wallet.balanceCents)}
            </span>
          ) : (
            <span style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>
              Sem carteira
            </span>
          )}
        </div>
      </div>

      <button
        onClick={() => void logout()}
        style={{
          background: 'none',
          border: '1px solid rgba(255,255,255,0.1)',
          borderRadius: '6px',
          color: 'var(--text-secondary)',
          fontSize: '12px',
          padding: '6px 12px',
          cursor: 'pointer',
          transition: 'all 0.2s ease',
        }}
        onMouseEnter={(e) => {
          ;(e.currentTarget as HTMLButtonElement).style.borderColor = '#EF4444'
          ;(e.currentTarget as HTMLButtonElement).style.color = '#EF4444'
        }}
        onMouseLeave={(e) => {
          ;(e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(255,255,255,0.1)'
          ;(e.currentTarget as HTMLButtonElement).style.color = 'var(--text-secondary)'
        }}
      >
        Sair
      </button>
    </div>
  )
}
