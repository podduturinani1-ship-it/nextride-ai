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
}: {
  booking: Booking
  route?: RouteInfo | null
  routeTarget?: 'pickup' | 'destination' | null
  onStart: () => void
  onComplete: () => void
  onCancel: () => void
  busyAction: 'start' | 'complete' | 'cancel' | null
}) {
  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false)
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false)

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
        className="animate-fade-up rounded-2xl border border-white/[0.12] bg-[#19191b] p-5"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-xs text-[#85858b] tabular-nums">
                {booking.booking_code}
              </span>
              {leg.isMultimodal && <Badge variant={leg.isPrimaryVariant}>{leg.badge}</Badge>}
            </div>
            <h2 className="mt-1 text-lg font-medium text-[#ededed]">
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
                    done ? 'bg-[#ededed]' : 'bg-[#232325]'
                  }`}
                />
                <span className={`text-xs ${done ? 'text-[#ededed]' : 'text-[#85858b]'}`}>
                  {step.label}
                </span>
              </div>
            )
          })}
        </div>

        {/* Current Target First */}
        <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#141415] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-xs text-[#a1a1a6]">
                <span
                  className={`h-2 w-2 shrink-0 ${
                    isBeforeStart ? 'rounded-full bg-[#4cc38a]' : 'rounded-[2px] bg-[#e5484d]'
                  }`}
                  aria-hidden="true"
                />
                {currentTargetRole}
              </p>
              <p className="mt-1 break-words text-base font-medium leading-snug text-[#ededed]">
                {currentTarget.address}
              </p>
              {route && !route.is_fallback && routeTarget === (isBeforeStart ? 'pickup' : 'destination') && (
                <p className="mt-1.5 font-mono text-xs text-[#4cc38a] tabular-nums">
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
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[8px] border border-white/[0.1] bg-[#232325] px-3 text-xs font-medium text-[#ededed] transition-colors hover:bg-[#2c2c30] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ededed]"
                aria-label={`Navigate to ${currentTargetRole} in Google Maps`}
              >
                Navigate
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
              </a>
            )}
          </div>

          <div className="mt-3 border-t border-white/[0.06] pt-3">
            <p className="text-xs text-[#85858b]">
              {isBeforeStart ? `Next: ${leg.dropRole}` : `Picked up from: ${leg.pickupRole}`}
            </p>
            <p className="mt-0.5 break-words text-xs text-[#a1a1a6]">
              {isBeforeStart ? booking.destination.address : booking.pickup.address}
            </p>
          </div>
        </div>

        {/* Leg-specific handoff guidance for Metro + Ride & Two-Stage */}
        {leg.isMultimodal && leg.nextStepNote && (
          <p className="mt-3 rounded-[10px] border border-white/[0.08] bg-[#232325]/60 px-3 py-2 text-xs leading-relaxed text-[#a1a1a6]">
            {leg.nextStepNote}
          </p>
        )}

        {/* Passenger & Fare */}
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-white/[0.08] bg-[#232325] text-[#a1a1a6]">
              <User className="h-4 w-4" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-[#ededed]">
                {booking.passenger?.name || 'Passenger'}
              </p>
              <p className="font-mono text-xs text-[#85858b] tabular-nums">
                {formatDistance(booking.distance_km)} · {formatDuration(booking.duration_min)}
              </p>
            </div>
          </div>

          <div className="shrink-0 text-right">
            <p className="font-mono text-lg font-medium text-[#ededed] tabular-nums">
              {formatCurrency(booking.fare_estimated, booking.currency)}
            </p>
            <p className="text-xs text-[#85858b]">Est. fare</p>
          </div>
        </div>

        {booking.passenger?.phone_masked && (
          <div className="mt-3 flex items-center gap-2 rounded-[8px] border border-white/[0.08] bg-[#141415] px-3 py-2 text-xs text-[#a1a1a6]">
            <Phone className="h-3.5 w-3.5 text-[#85858b]" strokeWidth={1.5} />
            <span className="font-mono tabular-nums">{booking.passenger.phone_masked}</span>
            <span className="text-[#85858b]">(masked)</span>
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
                className="min-h-[44px] text-[#e5484d] hover:bg-[#e5484d]/10 hover:text-[#f09b9e]"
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
        <p className="text-sm leading-relaxed text-[#a1a1a6]">
          Confirm that you have dropped the passenger at{' '}
          <span className="text-[#ededed]">{booking.destination.address}</span>. Estimated gross
          fare is{' '}
          <span className="font-mono font-medium text-[#ededed] tabular-nums">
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
        <p className="text-sm leading-relaxed text-[#a1a1a6]">
          The passenger will be notified that ride{' '}
          <span className="font-mono text-[#ededed] tabular-nums">{booking.booking_code}</span> was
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
