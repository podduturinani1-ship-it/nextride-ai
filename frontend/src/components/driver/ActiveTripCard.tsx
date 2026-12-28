import { useState } from 'react'
import {
  CheckCircle2,
  ExternalLink,
  Phone,
  Play,
  User,
  XCircle,
} from 'lucide-react'
import type { Booking, RouteInfo } from '../../types'
import { rideApi } from '../../services/rideApi'
import { useToast } from '../../context/ToastContext'
import {
  buildNavigateUrl,
  formatCurrency,
  formatDistance,
  formatDuration,
  getLegContext,
} from '../../utils/format'
import { Badge, StatusBadge } from '../common/Badge'
import { Button } from '../common/Button'
import { Modal } from '../common/Feedback'

const TRIP_STEPS = [
  { key: 'accepted', label: 'Pickup' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'completed', label: 'Done' },
] as const

export function ActiveTripCard({
  booking,
  route,
  routeTarget,
  onStart,
  onComplete,
  onCancel,
  busyAction,
  onEarlyDropoffResolved,
}: {
  booking: Booking
  route?: RouteInfo | null
  routeTarget?: 'pickup' | 'destination' | null
  onStart: () => void
  onComplete: () => void
  onCancel: () => void
  busyAction: 'start' | 'complete' | 'cancel' | null
  onEarlyDropoffResolved?: () => void
}) {
  const { showToast } = useToast()
  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false)
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false)
  const [dropBusy, setDropBusy] = useState<'accept' | 'decline' | null>(null)

  const handleEarlyDropoffDecision = async (decision: 'accept' | 'decline') => {
    setDropBusy(decision)
    try {
      await rideApi.respondEarlyDropoff(booking.id, decision)
      showToast(
        decision === 'accept'
          ? 'Early drop-off accepted. Destination updated.'
          : 'Early drop-off declined. Original destination kept.',
        'info'
      )
      onEarlyDropoffResolved?.()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to respond to request.', 'error')
    } finally {
      setDropBusy(null)
    }
  }

  const leg = getLegContext(booking.trip_type)
  const isBeforeStart = booking.status === 'accepted'
  const currentTarget = isBeforeStart ? booking.pickup : booking.destination
  const currentTargetRole = isBeforeStart ? leg.pickupRole : leg.dropRole
  const navigateUrl = buildNavigateUrl(currentTarget.lat, currentTarget.lng)
  const stepIndex = booking.status === 'in_progress' ? 1 : 0

  return (
    <>
      <section
        aria-label={`Active ride ${booking.booking_code}`}
        className="animate-fade-up rounded-2xl border border-[var(--nr-border-mid)] bg-[var(--nr-card)] p-5"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                {booking.booking_code}
              </span>
              {leg.isMultimodal && <Badge variant={leg.isPrimaryVariant}>{leg.badge}</Badge>}
              {booking.rider_details && !booking.rider_details.is_self && booking.rider_details.name && (
                <Badge variant="warning">Rider: {booking.rider_details.name}</Badge>
              )}
            </div>
            <h2 className="mt-1 text-lg font-medium text-[var(--nr-text)]">
              {isBeforeStart ? 'Head to pickup' : 'Head to drop-off'}
            </h2>
          </div>
          <StatusBadge status={booking.status} />
        </div>

        {/* Real backend state stepper (no fake Arrived or OTP steps) */}
        <div className="mt-4 grid grid-cols-3 gap-2" aria-label="Trip progress">
          {TRIP_STEPS.map((step, idx) => {
            const done = stepIndex >= idx
            return (
              <div key={step.key} className="flex flex-col gap-1.5">
                <div
                  className={`h-1 rounded-full transition-colors duration-200 ${
                    done ? 'bg-[var(--nr-accent)]' : 'bg-[var(--nr-raised)]'
                  }`}
                />
                <span className={`text-xs ${done ? 'text-[var(--nr-text)]' : 'text-[var(--nr-muted)]'}`}>
                  {step.label}
                </span>
              </div>
            )
          })}
        </div>

        {/* Current Target First */}
        <div className="mt-4 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-xs text-[var(--nr-secondary)]">
                <span
                  className={`h-2 w-2 shrink-0 ${
                    isBeforeStart ? 'rounded-full bg-[#4cc38a]' : 'rounded-[2px] bg-[#e5484d]'
                  }`}
                  aria-hidden="true"
                />
                {currentTargetRole}
              </p>
              <p className="mt-1 break-words text-base font-medium leading-snug text-[var(--nr-text)]">
                {currentTarget.address}
              </p>
              {route && !route.is_fallback && routeTarget === (isBeforeStart ? 'pickup' : 'destination') && (
                <p className="mt-1.5 font-mono text-xs text-[var(--nr-positive-text)] tabular-nums">
                  {formatDistance(route.distance_km)} · ~{formatDuration(route.duration_min)} road route to{' '}
                  {isBeforeStart ? 'pickup' : 'drop-off'}
                </p>
              )}
            </div>
            {navigateUrl && (
              <a
                href={navigateUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--nr-border-mid)] bg-[var(--nr-raised)] px-3 text-xs font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nr-accent)]"
                aria-label={`Navigate to ${currentTargetRole} in Google Maps`}
              >
                Navigate
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
              </a>
            )}
          </div>

          <div className="mt-3 border-t border-[var(--nr-border-subtle)] pt-3">
            <p className="text-xs text-[var(--nr-muted)]">
              {isBeforeStart ? `Next: ${leg.dropRole}` : `Picked up from: ${leg.pickupRole}`}
            </p>
            <p className="mt-0.5 break-words text-xs text-[var(--nr-secondary)]">
              {isBeforeStart ? booking.destination.address : booking.pickup.address}
            </p>
          </div>
        </div>

        {/* Leg-specific handoff guidance for Metro + Ride & Two-Stage */}
        {leg.isMultimodal && leg.nextStepNote && (
          <p className="mt-3 rounded-[10px] border border-[var(--nr-border)] bg-[var(--nr-raised)] px-3 py-2 text-xs leading-relaxed text-[var(--nr-secondary)]">
            {leg.nextStepNote}
          </p>
        )}

        {/* Pending Early Drop-off Request from Passenger */}
        {booking.status === 'in_progress' &&
          booking.early_dropoff_request?.status === 'pending' && (
            <div className="mt-4 rounded-xl border border-[#e5a93b]/35 bg-[#e5a93b]/10 p-3.5 text-xs">
              <p className="font-medium text-[var(--nr-text)]">Early drop-off requested</p>
              <p className="mt-1 text-[var(--nr-secondary)]">
                Proposed stop:{' '}
                <span className="font-medium text-[var(--nr-text)]">
                  {booking.early_dropoff_request.location.address}
                </span>
              </p>
              {booking.early_dropoff_request.note && (
                <p className="mt-0.5 text-[var(--nr-muted)]">
                  Note: {booking.early_dropoff_request.note}
                </p>
              )}
              <p className="mt-1.5 text-[var(--nr-muted)]">
                Accepting updates the drop-off stop while keeping the trip in progress. Original fare/distance estimates are not automatically recalculated.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={dropBusy === 'decline'}
                  disabled={dropBusy !== null}
                  onClick={() => void handleEarlyDropoffDecision('decline')}
                >
                  Decline
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  loading={dropBusy === 'accept'}
                  disabled={dropBusy !== null}
                  onClick={() => void handleEarlyDropoffDecision('accept')}
                >
                  Accept stop
                </Button>
              </div>
            </div>
          )}

        {/* Passenger & Fare */}
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--nr-border)] pt-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] text-[var(--nr-secondary)]">
              <User className="h-4 w-4" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-[var(--nr-text)]">
                {booking.passenger?.name || 'Passenger'}
              </p>
              <p className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                {formatDistance(booking.distance_km)} · {formatDuration(booking.duration_min)}
              </p>
            </div>
          </div>

          <div className="shrink-0 text-right">
            <p className="font-mono text-lg font-medium text-[var(--nr-text)] tabular-nums">
              {formatCurrency(booking.fare_estimated, booking.currency)}
            </p>
            <p className="text-xs text-[var(--nr-muted)]">Est. fare</p>
          </div>
        </div>

        {booking.passenger?.phone_masked && (
          <div className="mt-3 flex items-center gap-2 rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-bg)] px-3 py-2 text-xs text-[var(--nr-secondary)]">
            <Phone className="h-3.5 w-3.5 text-[var(--nr-muted)]" strokeWidth={1.5} />
            <span className="font-mono tabular-nums">{booking.passenger.phone_masked}</span>
            <span className="text-[var(--nr-muted)]">(masked)</span>
          </div>
        )}

        {/* Single primary operational action */}
        <div className="mt-5 flex flex-col gap-2.5">
          {isBeforeStart && (
            <>
              <Button
                variant="primary"
                size="lg"
                fullWidth
                loading={busyAction === 'start'}
                disabled={busyAction !== null}
                onClick={onStart}
                className="min-h-[48px]"
              >
                <Play className="h-4 w-4" strokeWidth={1.5} />
                Start ride
              </Button>
              <Button
                variant="ghost"
                size="md"
                fullWidth
                loading={busyAction === 'cancel'}
                disabled={busyAction !== null}
                onClick={() => setConfirmCancelOpen(true)}
                className="min-h-[44px] text-[var(--nr-negative-text)] hover:bg-[#e5484d]/10 hover:text-[var(--nr-negative-text)]"
              >
                <XCircle className="h-4 w-4" strokeWidth={1.5} />
                Cancel ride
              </Button>
            </>
          )}

          {booking.status === 'in_progress' && (
            <Button
              variant="success"
              size="lg"
              fullWidth
              loading={busyAction === 'complete'}
              disabled={busyAction !== null}
              onClick={() => setConfirmCompleteOpen(true)}
              className="min-h-[48px]"
            >
              <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
              Complete ride
            </Button>
          )}
        </div>
      </section>

      {/* Confirm Complete Modal */}
      <Modal
        open={confirmCompleteOpen}
        onClose={() => setConfirmCompleteOpen(false)}
        title="Complete this ride?"
      >
        <p className="text-sm leading-relaxed text-[var(--nr-secondary)]">
          Confirm that you have dropped the passenger at{' '}
          <span className="text-[var(--nr-text)]">{booking.destination.address}</span>. Estimated gross
          fare is{' '}
          <span className="font-mono font-medium text-[var(--nr-text)] tabular-nums">
            {formatCurrency(booking.fare_estimated, booking.currency)}
          </span>
          .
        </p>
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <Button
            variant="secondary"
            size="lg"
            onClick={() => setConfirmCompleteOpen(false)}
            disabled={busyAction !== null}
            className="min-h-[48px]"
          >
            Keep riding
          </Button>
          <Button
            variant="success"
            size="lg"
            loading={busyAction === 'complete'}
            disabled={busyAction !== null}
            onClick={() => {
              setConfirmCompleteOpen(false)
              onComplete()
            }}
            className="min-h-[48px]"
          >
            Confirm complete
          </Button>
        </div>
      </Modal>

      {/* Confirm Cancel Modal */}
      <Modal
        open={confirmCancelOpen}
        onClose={() => setConfirmCancelOpen(false)}
        title="Cancel this ride?"
      >
        <p className="text-sm leading-relaxed text-[var(--nr-secondary)]">
          The passenger will be notified that ride{' '}
          <span className="font-mono text-[var(--nr-text)] tabular-nums">{booking.booking_code}</span> was
          cancelled.
        </p>
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <Button
            variant="secondary"
            size="lg"
            onClick={() => setConfirmCancelOpen(false)}
            disabled={busyAction !== null}
            className="min-h-[48px]"
          >
            Keep ride
          </Button>
          <Button
            variant="danger"
            size="lg"
            loading={busyAction === 'cancel'}
            disabled={busyAction !== null}
            onClick={() => {
              setConfirmCancelOpen(false)
              onCancel()
            }}
            className="min-h-[48px]"
          >
            Confirm cancel
          </Button>
        </div>
      </Modal>
    </>
  )
}
