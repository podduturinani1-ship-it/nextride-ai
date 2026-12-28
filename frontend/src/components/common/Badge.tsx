import React from 'react'
import type { BookingStatus } from '../../types'
import { formatStatusLabel } from '../../utils/format'

type BadgeVariant = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

const variantStyles: Record<BadgeVariant, string> = {
  neutral: 'bg-[var(--nr-raised)] text-[var(--nr-secondary)] border-[var(--nr-border)]',
  success: 'bg-[var(--nr-positive)]/12 text-[var(--nr-positive-text)] border-[var(--nr-positive)]/30',
  warning: 'bg-[var(--nr-warning)]/12 text-[var(--nr-warning-text)] border-[var(--nr-warning)]/30',
  danger: 'bg-[var(--nr-negative)]/12 text-[var(--nr-negative-text)] border-[var(--nr-negative)]/30',
  info: 'bg-[var(--nr-info)]/10 text-[var(--nr-info-text)] border-[var(--nr-info)]/25',
}

export function Badge({
  children,
  variant = 'neutral',
  className = '',
}: {
  children: React.ReactNode
  variant?: BadgeVariant
  className?: string
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium ${variantStyles[variant]} ${className}`}
    >
      {children}
    </span>
  )
}

export function StatusBadge({ status }: { status: BookingStatus }) {
  const variant: BadgeVariant =
    status === 'completed'
      ? 'success'
      : status === 'cancelled'
        ? 'danger'
        : status === 'in_progress' || status === 'scheduled'
          ? 'info'
          : status === 'accepted'
            ? 'success'
            : status === 'assigned'
              ? 'warning'
              : 'neutral'

  return (
    <Badge variant={variant}>
      {(status === 'requested' || status === 'assigned' || status === 'in_progress') && (
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            status === 'in_progress' ? 'bg-[var(--nr-positive)]' : 'bg-current'
          }`}
        />
      )}
      {formatStatusLabel(status)}
    </Badge>
  )
}
