import { Outlet } from '@tanstack/react-router'
import { useEffect } from 'react'
import { userManager } from '../lib/auth'
import { useAuthStore } from '../stores/authStore'
import type { User } from 'oidc-client-ts'

export function RootLayout() {
  const setUser = useAuthStore((s) => s.setUser)

  useEffect(() => {
    void userManager.getUser().then(setUser)
    userManager.events.addUserLoaded(setUser)
    return () => {
      userManager.events.removeUserLoaded(setUser as (user: User) => void)
    }
  }, [setUser])

  return <Outlet />
}
