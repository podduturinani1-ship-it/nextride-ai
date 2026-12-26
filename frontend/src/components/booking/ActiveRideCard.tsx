import { Phone, Star, Clock, ShieldCheck, CheckCircle2, XCircle } from 'lucide-react'
import type { Booking, RouteInfo } from '../../types'
import {
  describeDriverLocation,
  formatCategoryLabel,
  formatCurrency,
  formatDistance,
  formatDuration,
} from '../../utils/format'
import { StatusBadge } from '../common/Badge'
import { Button } from '../common/Button'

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
  onCancel,
  cancelling = false,
  onBookAnother,
}: {
  booking: Booking
  liveRoute?: RouteInfo | null
  onCancel?: () => void
  cancelling?: boolean
  onBookAnother?: () => void
}) {
  const stepIndex = STEPS.findIndex((s) => s.key === booking.status)
  const canCancel =
    booking.status === 'requested' ||
    booking.status === 'assigned' ||
    booking.status === 'accepted'
  const isTerminal = booking.status === 'completed' || booking.status === 'cancelled'
  const locFreshness = !isTerminal ? describeDriverLocation(booking.driver?.current_location) : null

  return (
    <div className="animate-fade-up rounded-2xl border border-white/[0.08] bg-[#19191b] p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs text-[#85858b] tabular-nums">
            Booking {booking.booking_code}
          </p>
          <h2 className="mt-1 text-lg font-medium text-[#ededed]">
            {booking.status === 'requested' && 'Looking for a nearby driver'}
            {booking.status === 'assigned' && 'Waiting for driver confirmation'}
            {booking.status === 'accepted' && 'Driver on the way'}
            {booking.status === 'in_progress' && 'Heading to destination'}
            {booking.status === 'completed' && 'Ride completed'}
            {booking.status === 'cancelled' && 'Ride cancelled'}
          </h2>
        </div>
        <StatusBadge status={booking.status} />
      </div>

      {booking.status !== 'cancelled' ? (
        <div className="mt-5 grid grid-cols-5 gap-1.5">
          {STEPS.map((step, idx) => {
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
      ) : (
        <div className="mt-4 flex items-center gap-2 rounded-[10px] border border-[#e5484d]/25 bg-[#e5484d]/[0.08] px-3.5 py-2.5 text-xs text-[#f09b9e]">
          <XCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span>{booking.cancel_reason || 'This ride was cancelled'}</span>
        </div>
      )}

      {booking.driver && (
        <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#141415] p-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[#232325] text-sm font-medium text-[#ededed]">
              {booking.driver.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-medium text-[#ededed]">
                  {booking.driver.name}
                </p>
                <span className="inline-flex items-center gap-1 font-mono text-xs text-[#a1a1a6] tabular-nums">
                  <Star className="h-3 w-3 fill-[#e5a93b] text-[#e5a93b]" strokeWidth={1.5} />
                  {booking.driver.rating.toFixed(1)}
                </span>
              </div>
              <p className="truncate text-xs text-[#a1a1a6]">
                {booking.driver.vehicle_model} · {booking.driver.vehicle_plate}
              </p>
              <p className="mt-0.5 text-xs text-[#85858b]">
                {isTerminal ? (
                  'Driver location sharing stopped after ride ended'
                ) : booking.driver.current_location && locFreshness ? (
                  <>
                    <span className={locFreshness.isVerifiedGps ? 'text-[#4cc38a]' : 'text-[#a1a1a6]'}>
                      {locFreshness.sourceLabel}
                    </span>
                    {locFreshness.isStale && (
                      <span className="text-[#e5a93b]"> · Stale</span>
                    )}
                    {' · '}
                    <span className="font-mono tabular-nums">{locFreshness.ageLabel}</span>
                    {booking.driver.current_location.label &&
                      ` · ${booking.driver.current_location.label}`}
                  </>
                ) : (
                  'Live driver GPS unavailable'
                )}
              </p>
              {!isTerminal && liveRoute && !liveRoute.is_fallback && (booking.status === 'accepted' || booking.status === 'in_progress') && (
                <p className="mt-1 font-mono text-xs text-[#4cc38a] tabular-nums">
                  {formatDistance(liveRoute.distance_km)} · ~{formatDuration(liveRoute.duration_min)}{' '}
                  {booking.status === 'accepted' ? 'road route to pickup' : 'remaining road route'}
                </p>
              )}
            </div>
          </div>

          {booking.driver.phone_masked && (
            <div className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] border border-white/[0.08] bg-[#232325] px-2.5 py-1.5 font-mono text-xs text-[#a1a1a6] tabular-nums">
              <Phone className="h-3.5 w-3.5" strokeWidth={1.5} />
              {booking.driver.phone_masked}
            </div>
          )}
        </div>
      )}

      {booking.status === 'requested' && (
        <div className="mt-4 flex items-center gap-2.5 rounded-[10px] border border-white/[0.06] bg-[#141415] px-3.5 py-3 text-xs text-[#a1a1a6]">
          <Clock className="h-4 w-4 shrink-0 text-[#85858b]" strokeWidth={1.5} />
          <span>
            No {formatCategoryLabel(booking.category).toLowerCase()} driver is free right now. One
            will be assigned as soon as a driver goes online.
          </span>
        </div>
      )}

      {/* Signature Pickup → Destination route line */}
      <div className="mt-5 flex items-stretch gap-3 border-t border-white/[0.06] pt-4">
        <div className="flex flex-col items-center py-1" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-[#4cc38a]" />
          <span className="my-1.5 w-px flex-1 bg-white/20" />
          <span className="h-2.5 w-2.5 rounded-xs bg-[#e5484d]" />
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <p className="text-xs text-[#85858b]">Pickup</p>
            <p className="text-sm font-medium text-[#ededed]">{booking.pickup.address}</p>
          </div>
          <div>
            <p className="text-xs text-[#85858b]">Destination</p>
            <p className="text-sm font-medium text-[#ededed]">{booking.destination.address}</p>
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-white/[0.06] bg-[#141415] p-3 text-center">
        <div>
          <p className="text-xs text-[#85858b]">Ride</p>
          <p className="mt-0.5 text-xs font-medium text-[#ededed]">
            {formatCategoryLabel(booking.category)}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#85858b]">Distance</p>
          <p className="mt-0.5 font-mono text-xs font-medium text-[#ededed] tabular-nums">
            {formatDistance(booking.distance_km)} · {formatDuration(booking.duration_min)}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#85858b]">
            {booking.fare_final ? 'Final fare' : 'Est. fare'}
          </p>
          <p className="mt-0.5 font-mono text-xs font-medium text-[#ededed] tabular-nums">
            {formatCurrency(booking.fare_final ?? booking.fare_estimated, booking.currency)}
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-1.5 text-xs text-[#85858b]">
        <ShieldCheck className="h-3.5 w-3.5 text-[#4cc38a]" strokeWidth={1.5} />
        <span>Estimated fare and local driver matching</span>
      </div>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        {canCancel && onCancel && (
          <Button variant="secondary" fullWidth loading={cancelling} onClick={onCancel}>
            Cancel ride
          </Button>
        )}
        {isTerminal && onBookAnother && (
          <Button variant="primary" fullWidth onClick={onBookAnother}>
            {booking.status === 'completed' && (
              <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
            )}
            Book another ride
          </Button>
        )}
      </div>
    </div>
  )
}
