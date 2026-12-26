import React, { createContext, useCallback, useContext, useRef, useState } from 'react'
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react'

type ToastVariant = 'success' | 'error' | 'info'

interface ToastItem {
  id: number
  message: string
  variant: ToastVariant
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const seqRef = useRef(0)

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'info') => {
      seqRef.current += 1
      const id = seqRef.current
      setToasts((prev) => [...prev.slice(-2), { id, message, variant }])
      window.setTimeout(() => dismiss(id), 4200)
    },
    [dismiss]
  )

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        className="pointer-events-none fixed bottom-24 left-1/2 z-[1000] flex w-full max-w-sm -translate-x-1/2 flex-col gap-2 px-4 md:bottom-5 md:left-auto md:right-5 md:translate-x-0 md:px-0"
        aria-live="polite"
      >
        {toasts.map((toast) => {
          const Icon =
            toast.variant === 'success'
              ? CheckCircle2
              : toast.variant === 'error'
                ? AlertCircle
                : Info
          const borderColor =
            toast.variant === 'success'
              ? 'border-[#4cc38a]/30'
              : toast.variant === 'error'
                ? 'border-[#e5484d]/30'
                : 'border-white/[0.1]'
          const iconColor =
            toast.variant === 'success'
              ? 'text-[#4cc38a]'
              : toast.variant === 'error'
                ? 'text-[#e5484d]'
                : 'text-[#a1a1a6]'
          return (
            <div
              key={toast.id}
              className={`animate-fade-up pointer-events-auto flex items-start gap-3 rounded-xl border bg-[#19191b] px-4 py-3 text-sm text-[#ededed] shadow-[0_8px_24px_rgba(0,0,0,0.4)] ${borderColor}`}
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} strokeWidth={1.5} />
              <p className="flex-1 leading-snug">{toast.message}</p>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="text-[#85858b] transition-colors hover:text-[#ededed]"
                aria-label="Dismiss notification"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
