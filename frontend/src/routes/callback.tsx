import { useEffect } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { userManager } from '../lib/auth'
import { useAuthStore } from '../stores/authStore'

export function CallbackPage() {
  const navigate = useNavigate()
  const setUser = useAuthStore((s) => s.setUser)

  useEffect(() => {
    userManager
      .signinRedirectCallback()
      .then((user) => {
        setUser(user)
        void navigate({ to: '/' })
      })
      .catch(() => void navigate({ to: '/login' }))
  }, [navigate, setUser])

  return (
    <div
      className="flex min-h-screen items-center justify-center"
      style={{ backgroundColor: 'var(--bg-primary)' }}
    >
      <p style={{ color: 'var(--text-secondary)' }}>Autenticando...</p>
    </div>
  )
}
