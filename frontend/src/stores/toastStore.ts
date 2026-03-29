import { create } from 'zustand'

export type ToastType = 'success' | 'error' | 'warning'

export interface Toast {
  id: string
  message: string
  type: ToastType
}

interface ToastState {
  toasts: Toast[]
}

interface ToastActions {
  addToast: (message: string, type: ToastType) => void
  removeToast: (id: string) => void
}

type ToastStore = ToastState & ToastActions

export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],

  addToast: (message, type) => {
    const id = Math.random().toString(36).slice(2)
    set((prev) => ({ toasts: [...prev.toasts, { id, message, type }] }))
  },

  removeToast: (id) => {
    set((prev) => ({ toasts: prev.toasts.filter((t) => t.id !== id) }))
  },
}))
