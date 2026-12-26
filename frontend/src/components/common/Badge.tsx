import React from 'react'
import type { BookingStatus } from '../../types'
import { formatStatusLabel } from '../../utils/format'

type BadgeVariant = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

const variantStyles: Record<BadgeVariant, string> = {
  neutral: 'bg-[#232325] text-[#a1a1a6] border-white/[0.08]',
  success: 'bg-[#4cc38a]/12 text-[#4cc38a] border-[#4cc38a]/25',
  warning: 'bg-[#e5a93b]/12 text-[#e5a93b] border-[#e5a93b]/25',
  danger: 'bg-[#e5484d]/12 text-[#e5484d] border-[#e5484d]/25',
  info: 'bg-white/[0.06] text-[#ededed] border-white/[0.12]',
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
        : status === 'in_progress'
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
            status === 'in_progress' ? 'bg-[#4cc38a]' : 'bg-current'
          }`}
        />
      )}
      {formatStatusLabel(status)}
    </Badge>
  )
}
