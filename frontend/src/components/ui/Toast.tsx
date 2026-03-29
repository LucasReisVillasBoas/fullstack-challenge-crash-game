import { useEffect, useRef } from 'react'
import { useToastStore, type Toast } from '../../stores/toastStore'

function ToastItem({ toast }: { toast: Toast }) {
  const removeToast = useToastStore((s) => s.removeToast)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    timerRef.current = setTimeout(() => {
      removeToast(toast.id)
    }, 4000)
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [toast.id, removeToast])

  const bgColor =
    toast.type === 'success'
      ? '#00FF88'
      : toast.type === 'error'
        ? '#EF4444'
        : '#F59E0B'

  const textColor = toast.type === 'success' ? '#0F0F1A' : '#FFFFFF'

  return (
    <div
      style={{
        backgroundColor: bgColor,
        color: textColor,
        padding: '12px 16px',
        borderRadius: '8px',
        marginTop: '8px',
        fontWeight: 600,
        fontSize: '14px',
        minWidth: '260px',
        maxWidth: '360px',
        boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
        animation: 'slideInRight 0.2s ease-out',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
      }}
    >
      <span>{toast.message}</span>
      <button
        onClick={() => removeToast(toast.id)}
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: textColor,
          fontSize: '16px',
          lineHeight: 1,
          opacity: 0.7,
          flexShrink: 0,
        }}
        aria-label="Fechar"
      >
        ×
      </button>
    </div>
  )
}

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts)

  return (
    <>
      <style>{`
        @keyframes slideInRight {
          from { transform: translateX(100%); opacity: 0; }
          to   { transform: translateX(0);   opacity: 1; }
        }
      `}</style>
      <div
        style={{
          position: 'fixed',
          bottom: '16px',
          right: '16px',
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
        }}
      >
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} />
        ))}
      </div>
    </>
  )
}
