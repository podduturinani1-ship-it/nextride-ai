import { Check, Clock, Route, User, X } from 'lucide-react'
import type { Booking } from '../../types'
import {
  formatCategoryLabel,
  formatCurrency,
  formatDistance,
  formatDuration,
  getLegContext,
} from '../../utils/format'
import { Badge } from '../common/Badge'
import { Button } from '../common/Button'

export function IncomingRequestCard({
  booking,
  onAccept,
  onDecline,
  busyAction,
}: {
  booking: Booking
  onAccept: () => void
  onDecline: () => void
  busyAction: 'accept' | 'decline' | null
}) {
  const leg = getLegContext(booking.trip_type)

  return (
    <section
      aria-label={`Incoming ride request ${booking.booking_code}`}
      className="animate-fade-up rounded-2xl border border-[var(--nr-border-strong)] bg-[var(--nr-card)] p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="warning">New request</Badge>
            {leg.isMultimodal && <Badge variant={leg.isPrimaryVariant}>{leg.badge}</Badge>}
          </div>
          <p className="mt-2 font-mono text-[28px] font-medium leading-none text-[var(--nr-text)] tabular-nums">
            {formatCurrency(booking.fare_estimated, booking.currency)}
          </p>
          <p className="mt-1.5 text-xs text-[var(--nr-muted)]">
            {formatCategoryLabel(booking.category)} · Est. gross fare ·{' '}
            <span className="font-mono tabular-nums">{booking.booking_code}</span>
          </p>
        </div>

        <div className="shrink-0 text-right font-mono text-xs text-[var(--nr-secondary)] tabular-nums">
          <p className="inline-flex items-center gap-1.5 font-medium text-[var(--nr-text)]">
            <Route className="h-3.5 w-3.5 text-[var(--nr-muted)]" strokeWidth={1.5} />
            {formatDistance(booking.distance_km)}
          </p>
          <p className="mt-1 flex items-center justify-end gap-1.5">
            <Clock className="h-3.5 w-3.5 text-[var(--nr-muted)]" strokeWidth={1.5} />
            {formatDuration(booking.duration_min)}
          </p>
        </div>
      </div>

      {/* Signature NextRide circle -> hairline -> square route grammar */}
      <div className="mt-4 flex gap-3 border-y border-[var(--nr-border)] py-4">
        <div className="flex flex-col items-center pt-1" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-[#4cc38a]" />
          <span className="my-1 w-px flex-1 bg-[var(--nr-border-strong)]" />
          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#e5484d]" />
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="min-w-0">
            <p className="text-xs text-[var(--nr-muted)]">{leg.pickupRole}</p>
            <p className="mt-0.5 break-words text-[15px] font-medium leading-snug text-[var(--nr-text)]">
              {booking.pickup.address}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-[var(--nr-muted)]">{leg.dropRole}</p>
            <p className="mt-0.5 break-words text-[15px] font-medium leading-snug text-[var(--nr-text)]">
              {booking.destination.address}
            </p>
          </div>
        </div>
      </div>

      {leg.isMultimodal && leg.nextStepNote && (
        <p className="mt-3 rounded-[10px] border border-[var(--nr-border)] bg-[var(--nr-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--nr-secondary)]">
          {leg.nextStepNote}
        </p>
      )}

      <div className="mt-3 flex items-center gap-2 text-xs text-[var(--nr-secondary)]">
        <User className="h-4 w-4 shrink-0 text-[var(--nr-muted)]" strokeWidth={1.5} />
        <span className="min-w-0 truncate">
          {booking.passenger?.name || 'Passenger'}
          <span className="ml-1.5 text-[var(--nr-muted)]">· Contact shown after accept</span>
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <Button
          variant="secondary"
          size="lg"
          loading={busyAction === 'decline'}
          disabled={busyAction !== null}
          onClick={onDecline}
          className="min-h-[48px]"
        >
          <X className="h-4 w-4" strokeWidth={1.5} />
          Decline
        </Button>
        <Button
          variant="primary"
          size="lg"
          loading={busyAction === 'accept'}
          disabled={busyAction !== null}
          onClick={onAccept}
          className="min-h-[48px]"
        >
          <Check className="h-4 w-4" strokeWidth={1.5} />
          Accept ride
        </Button>
      </div>
    </section>
  )
}
