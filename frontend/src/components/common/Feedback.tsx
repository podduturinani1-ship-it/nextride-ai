import React from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Database, Info, X } from 'lucide-react'

interface StatusBannerProps {
  variant?: 'warning' | 'info' | 'database' | 'error' | 'success'
  children: React.ReactNode
  onDismiss?: () => void
  className?: string
}

export function StatusBanner({
  variant = 'info',
  children,
  onDismiss,
  className = '',
}: StatusBannerProps) {
  const styles =
    variant === 'warning'
      ? 'border-[var(--nr-warning)]/30 bg-[var(--nr-warning)]/10 text-[var(--nr-warning-text)]'
      : variant === 'error'
        ? 'border-[var(--nr-negative)]/30 bg-[var(--nr-negative)]/10 text-[var(--nr-negative-text)]'
        : variant === 'success'
          ? 'border-[var(--nr-positive)]/30 bg-[var(--nr-positive)]/10 text-[var(--nr-positive-text)]'
          : variant === 'database'
            ? 'border-[var(--nr-border)] bg-[var(--nr-card)] text-[var(--nr-secondary)]'
            : 'border-[var(--nr-border)] bg-[var(--nr-raised)] text-[var(--nr-text)]'

  const Icon =
    variant === 'warning' || variant === 'error'
      ? AlertTriangle
      : variant === 'database'
        ? Database
        : Info

  return (
    <div
      className={`flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-xs leading-relaxed ${styles} ${className}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
      <div className="min-w-0 flex-1">{children}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-current opacity-60 transition-opacity hover:opacity-100"
          aria-label="Dismiss notice"
        >
          <X className="h-4 w-4" strokeWidth={1.5} />
        </button>
      )}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--nr-border-mid)] bg-[var(--nr-card)] px-6 py-12 text-center shadow-[var(--nr-shadow-card)]">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-[10px] border border-[var(--nr-border)] bg-[var(--nr-raised)] text-[var(--nr-secondary)]">
        {icon}
      </div>
      <h3 className="text-base font-medium text-[var(--nr-text)]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-[var(--nr-secondary)]">{description}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
}) {
  if (!open) return null
  return createPortal(
    <div
      className="fixed inset-0 z-[950] flex items-end justify-center bg-[var(--nr-backdrop)] p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-fade-up max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-[var(--nr-border-mid)] bg-[var(--nr-card)] p-6 text-[var(--nr-text)] shadow-[var(--nr-shadow-panel)] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="text-lg font-medium text-[var(--nr-text)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] text-[var(--nr-secondary)] transition-colors hover:text-[var(--nr-text)]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  )
}
