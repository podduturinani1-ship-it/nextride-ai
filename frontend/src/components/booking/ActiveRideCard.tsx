import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Phone,
  Star,
  Clock,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Radio,
  Car,
} from 'lucide-react'
import type { Booking, NearbyDriversResponse, RouteInfo } from '../../types'
import {
  describeDriverLocation,
  formatCategoryLabel,
  formatCurrency,
  formatDistance,
  formatDuration,
} from '../../utils/format'
import { StatusBadge } from '../common/Badge'
import { Button } from '../common/Button'
import { Modal } from '../common/Feedback'

const STEPS = [
  { key: 'requested', label: 'Booked' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'accepted', label: 'En route' },
  { key: 'in_progress', label: 'Riding' },
  { key: 'completed', label: 'Done' },
]

export function ActiveRideCard({
  booking,
  liveRoute,
  nearbyInfo,
  onCancel,
  cancelling = false,
  onBookAnother,
}: {
  booking: Booking
  liveRoute?: RouteInfo | null
  nearbyInfo?: NearbyDriversResponse | null
  onCancel?: () => void
  cancelling?: boolean
  onBookAnother?: () => void
}) {
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false)

  const stepIndex = STEPS.findIndex((s) => s.key === booking.status)
  const canCancel =
    booking.status === 'requested' ||
    booking.status === 'assigned' ||
    booking.status === 'accepted'
  const isTerminal = booking.status === 'completed' || booking.status === 'cancelled'
  const isSearching = booking.status === 'requested' || booking.status === 'assigned'
  const locFreshness = !isTerminal ? describeDriverLocation(booking.driver?.current_location) : null

  const liveNearbyCount = nearbyInfo?.counts.live_gps_available ?? 0
  const noDriversAvailable = booking.status === 'requested' && !booking.driver && liveNearbyCount === 0
  const driverLocStatus = booking.driver?.location_status

  const handleConfirmCancel = () => {
    setConfirmCancelOpen(false)
    onCancel?.()
  }

  const heading = (() => {
    if (booking.status === 'requested') {
      return noDriversAvailable
        ? 'Waiting for a nearby driver.'
        : 'Finding your driver'
    }
    if (booking.status === 'assigned') return 'Finding your driver'
    if (booking.status === 'accepted') {
      return driverLocStatus === 'live_gps' ? 'Driver on the way' : 'Driver accepted'
    }
    if (booking.status === 'in_progress') return 'Heading to destination'
    if (booking.status === 'completed') return 'Ride completed'
    return 'Ride cancelled'
  })()

  return (
    <div className="animate-fade-up rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
            Booking {booking.booking_code}
          </p>
          <h2 className="mt-1 text-lg font-medium text-[var(--nr-text)]">{heading}</h2>
          {isSearching && (
            <p className="mt-1 text-xs text-[var(--nr-secondary)]">
              {noDriversAvailable
                ? 'No eligible drivers within 10 km right now. Continuing to search automatically.'
                : booking.status === 'assigned'
                  ? 'Request sent — waiting for driver confirmation.'
                  : 'Searching for available drivers within 10 km of your pickup...'}
            </p>
          )}
          {booking.status === 'accepted' && (
            <p className="mt-1 text-xs text-[var(--nr-positive-text)]">Driver accepted your ride</p>
          )}
        </div>
        <StatusBadge status={booking.status} />
      </div>

      {/* Subtle searching animation bar (stops immediately once accepted or terminal) */}
      {isSearching && (
        <div className="mt-4 overflow-hidden rounded-full bg-[var(--nr-raised)]">
          <div className="h-1 w-2/5 animate-pulse rounded-full bg-[#4cc38a] motion-reduce:animate-none" />
        </div>
      )}

      {/* Nearby verified live GPS count (real GPS drivers within 10 km only) */}
      {isSearching && (
        <div className="mt-4 rounded-xl border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] p-3.5 text-xs">
          <div className="flex items-center gap-2 text-[var(--nr-text)]">
            {liveNearbyCount > 0 ? (
              <Radio className="h-4 w-4 shrink-0 text-[var(--nr-positive-text)]" strokeWidth={1.5} />
            ) : (
              <Clock className="h-4 w-4 shrink-0 text-[var(--nr-warning-text)]" strokeWidth={1.5} />
            )}
            <span className="font-medium">
              {liveNearbyCount > 0
                ? `${liveNearbyCount} live GPS ${formatCategoryLabel(booking.category).toLowerCase()} ${liveNearbyCount === 1 ? 'driver' : 'drivers'} within 10 km`
                : booking.status === 'assigned'
                  ? 'Waiting for assigned driver to confirm'
                  : 'Waiting for a nearby driver.'}
            </span>
          </div>
          <p className="mt-1.5 text-[var(--nr-muted)]">
            Requests are sent only to online drivers sharing fresh device GPS within 10 km.
          </p>
        </div>
      )}

      {booking.status !== 'cancelled' ? (
        <div className="mt-5 grid grid-cols-5 gap-1.5">
          {STEPS.map((step, idx) => {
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
      ) : (
        <div className="mt-4 flex items-center gap-2 rounded-[10px] border border-[#e5484d]/25 bg-[#e5484d]/[0.08] px-3.5 py-2.5 text-xs text-[var(--nr-negative-text)]">
          <XCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span>{booking.cancel_reason || 'This ride was cancelled'}</span>
        </div>
      )}

      {booking.driver && (
        <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] p-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--nr-raised)] text-sm font-medium text-[var(--nr-text)]">
              {booking.driver.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-medium text-[var(--nr-text)]">
                  {booking.driver.name}
                </p>
                {typeof booking.driver.rating === 'number' && (
                  <span className="inline-flex items-center gap-1 font-mono text-xs text-[var(--nr-secondary)] tabular-nums">
                    <Star className="h-3 w-3 fill-[#e5a93b] text-[var(--nr-warning-text)]" strokeWidth={1.5} />
                    {booking.driver.rating.toFixed(1)}
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-[var(--nr-secondary)]">
                {formatCategoryLabel(booking.driver.vehicle_type)} · {booking.driver.vehicle_model} ·{' '}
                {booking.driver.vehicle_plate}
              </p>
              <p className="mt-0.5 text-xs text-[var(--nr-muted)]">
                {isTerminal ? (
                  'Driver location sharing stopped after ride ended'
                ) : driverLocStatus === 'live_gps' && booking.driver.current_location && locFreshness ? (
                  <>
                    <span className="text-[var(--nr-positive-text)]">Live GPS</span>
                    {' · '}
                    <span className="font-mono tabular-nums">{locFreshness.ageLabel}</span>
                    {booking.driver.current_location.label &&
                      ` · ${booking.driver.current_location.label}`}
                  </>
                ) : driverLocStatus === 'stale' ? (
                  <span className="text-[var(--nr-warning-text)]">
                    Driver location unavailable (last GPS fix is stale)
                  </span>
                ) : (
                  'Driver location unavailable'
                )}
              </p>
              {!isTerminal &&
                driverLocStatus === 'live_gps' &&
                liveRoute &&
                !liveRoute.is_fallback &&
                (booking.status === 'accepted' || booking.status === 'in_progress') && (
                  <p className="mt-1 font-mono text-xs text-[var(--nr-positive-text)] tabular-nums">
                    {formatDistance(liveRoute.distance_km)} · ~{formatDuration(liveRoute.duration_min)}{' '}
                    {booking.status === 'accepted'
                      ? 'road route to pickup'
                      : 'remaining road route'}
                  </p>
                )}
            </div>
          </div>

          {booking.driver.phone_masked && (
            <div className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] px-2.5 py-1.5 font-mono text-xs text-[var(--nr-secondary)] tabular-nums">
              <Phone className="h-3.5 w-3.5" strokeWidth={1.5} />
              {booking.driver.phone_masked}
            </div>
          )}
        </div>
      )}

      {/* Early drop-off request status (real backend record only) */}
      {booking.early_dropoff_request && (
        <div
          className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs ${
            booking.early_dropoff_request.status === 'accepted'
              ? 'border-[#4cc38a]/30 bg-[#4cc38a]/10 text-[var(--nr-positive-text)]'
              : booking.early_dropoff_request.status === 'declined'
                ? 'border-[#e5484d]/30 bg-[#e5484d]/10 text-[var(--nr-negative-text)]'
                : 'border-[#e5a93b]/30 bg-[#e5a93b]/10 text-[var(--nr-warning-text)]'
          }`}
        >
          <p className="font-medium">
            Early drop-off {booking.early_dropoff_request.status}:{' '}
            {booking.early_dropoff_request.location.address}
          </p>
          {booking.early_dropoff_request.status === 'accepted' && (
            <p className="mt-1 opacity-90">
              {booking.original_destination?.address
                ? `Original destination preserved: ${booking.original_destination.address}. `
                : ''}
              Fare and distance estimates still reflect the original booking (not automatically recalculated).
            </p>
          )}
          {booking.early_dropoff_request.status === 'pending' && (
            <p className="mt-1 opacity-90">
              Waiting for your driver to accept or decline. Your destination has not changed yet.
            </p>
          )}
        </div>
      )}

      {/* Signature Pickup → Destination route line */}
      <div className="mt-5 flex items-stretch gap-3 border-t border-[var(--nr-border-subtle)] pt-4">
        <div className="flex flex-col items-center py-1" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-[#4cc38a]" />
          <span className="my-1.5 w-px flex-1 bg-[var(--nr-border-strong)]" />
          <span className="h-2.5 w-2.5 rounded-xs bg-[#e5484d]" />
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <p className="text-xs text-[var(--nr-muted)]">Pickup</p>
            <p className="text-sm font-medium text-[var(--nr-text)]">{booking.pickup.address}</p>
          </div>
          <div>
            <p className="text-xs text-[var(--nr-muted)]">Destination</p>
            <p className="text-sm font-medium text-[var(--nr-text)]">{booking.destination.address}</p>
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] p-3 text-center">
        <div>
          <p className="text-xs text-[var(--nr-muted)]">Ride</p>
          <p className="mt-0.5 text-xs font-medium text-[var(--nr-text)]">
            {formatCategoryLabel(booking.category)}
          </p>
        </div>
        <div>
          <p className="text-xs text-[var(--nr-muted)]">Distance</p>
          <p className="mt-0.5 font-mono text-xs font-medium text-[var(--nr-text)] tabular-nums">
            {formatDistance(booking.distance_km)} · {formatDuration(booking.duration_min)}
          </p>
        </div>
        <div>
          <p className="text-xs text-[var(--nr-muted)]">
            {booking.fare_final ? 'Final fare' : 'Est. fare'}
          </p>
          <p className="mt-0.5 font-mono text-xs font-medium text-[var(--nr-text)] tabular-nums">
            {formatCurrency(booking.fare_final ?? booking.fare_estimated, booking.currency)}
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-1.5 text-xs text-[var(--nr-muted)]">
        <ShieldCheck className="h-3.5 w-3.5 text-[var(--nr-positive-text)]" strokeWidth={1.5} />
        <span>
          Estimated fare ·{' '}
          {booking.driver && driverLocStatus === 'live_gps'
            ? 'Live GPS driver'
            : booking.status === 'requested'
              ? 'Waiting for driver acceptance'
              : 'Verified GPS dispatch'}
        </span>
      </div>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        {canCancel && onCancel && (
          <Button
            variant="danger"
            fullWidth
            loading={cancelling}
            disabled={cancelling}
            onClick={() => setConfirmCancelOpen(true)}
          >
            Cancel ride
          </Button>
        )}
        {booking.status === 'in_progress' && (
          <p className="w-full rounded-[8px] border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] px-3 py-2 text-center text-xs text-[var(--nr-muted)]">
            <Car className="mr-1.5 inline h-3.5 w-3.5" strokeWidth={1.5} />
            Ride is in progress and cannot be cancelled.
          </p>
        )}
        {isTerminal && (
          <>
            {onBookAnother && (
              <Button variant="primary" fullWidth onClick={onBookAnother}>
                {booking.status === 'completed' && (
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                )}
                Book another ride
              </Button>
            )}
            <Link to="/activity" className="w-full">
              <Button variant="secondary" fullWidth>
                View Activity
              </Button>
            </Link>
          </>
        )}
      </div>

      <Modal
        open={confirmCancelOpen}
        onClose={() => setConfirmCancelOpen(false)}
        title="Cancel this ride?"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--nr-secondary)]">
            {booking.status === 'accepted'
              ? 'Your driver has already accepted this ride. Are you sure you want to cancel?'
              : 'This will stop searching for a driver and cancel your booking.'}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setConfirmCancelOpen(false)}>
              Keep ride
            </Button>
            <Button variant="danger" loading={cancelling} onClick={handleConfirmCancel}>
              Confirm cancel
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
