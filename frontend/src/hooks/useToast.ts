import { useCallback } from 'react'
import { useToastStore } from '../stores/toastStore'

export function useToast() {
  const addToast = useToastStore((s) => s.addToast)

  const success = useCallback(
    (msg: string) => addToast(msg, 'success'),
    [addToast],
  )

  const error = useCallback(
    (msg: string) => addToast(msg, 'error'),
    [addToast],
  )

  const warning = useCallback(
    (msg: string) => addToast(msg, 'warning'),
    [addToast],
  )

  return { success, error, warning }
}
