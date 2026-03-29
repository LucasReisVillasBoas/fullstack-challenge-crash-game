import { login } from '../lib/auth'

export function LoginPage() {
  return (
    <div
      style={{
        display: 'flex',
        minHeight: '100vh',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#0F0F1A',
        fontFamily: 'Inter, sans-serif',
      }}
    >
      <div
        style={{
          background: 'linear-gradient(135deg, #16213E 0%, #1a1a2e 100%)',
          border: '1px solid rgba(255,255,255,0.07)',
          borderRadius: '16px',
          padding: '48px 40px',
          textAlign: 'center',
          minWidth: '320px',
          maxWidth: '400px',
          width: '90%',
          boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
        }}
      >
        {/* Title */}
        <div
          style={{
            fontSize: '40px',
            fontWeight: 900,
            color: '#00FF88',
            letterSpacing: '-1px',
            marginBottom: '8px',
            textShadow: '0 0 24px rgba(0,255,136,0.4)',
          }}
        >
          Crash Game
        </div>

        {/* Subtitle */}
        <div
          style={{
            fontSize: '14px',
            color: '#9CA3AF',
            marginBottom: '40px',
          }}
        >
          Jungle Gaming — iGaming Platform
        </div>

        {/* Login button */}
        <button
          onClick={() => void login()}
          style={{
            width: '100%',
            padding: '14px 24px',
            borderRadius: '10px',
            border: 'none',
            backgroundColor: '#7C3AED',
            color: '#FFFFFF',
            fontWeight: 700,
            fontSize: '15px',
            cursor: 'pointer',
            transition: 'background-color 0.2s ease, transform 0.1s ease',
            letterSpacing: '0.02em',
          }}
          onMouseEnter={(e) => {
            ;(e.currentTarget as HTMLButtonElement).style.backgroundColor = '#6D28D9'
          }}
          onMouseLeave={(e) => {
            ;(e.currentTarget as HTMLButtonElement).style.backgroundColor = '#7C3AED'
          }}
          onMouseDown={(e) => {
            ;(e.currentTarget as HTMLButtonElement).style.transform = 'scale(0.98)'
          }}
          onMouseUp={(e) => {
            ;(e.currentTarget as HTMLButtonElement).style.transform = 'scale(1)'
          }}
        >
          Entrar com Keycloak
        </button>

        {/* Footer */}
        <div
          style={{
            marginTop: '32px',
            fontSize: '11px',
            color: 'rgba(156,163,175,0.5)',
          }}
        >
          v0.1.0
        </div>
      </div>
    </div>
  )
}
