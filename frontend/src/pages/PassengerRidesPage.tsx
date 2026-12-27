import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Car, Clock, Loader2, MapPin, ArrowRight } from 'lucide-react'
import { passengerApi } from '../services/rideApi'
import type { Booking } from '../types'
import {
  formatCategoryLabel,
  formatCurrency,
  formatDateTime,
  formatDistance,
  formatDuration,
} from '../utils/format'
import { StatusBadge } from '../components/common/Badge'
import { Button } from '../components/common/Button'
import { EmptyState, Modal, StatusBanner } from '../components/common/Feedback'

export function PassengerRidesPage() {
  const [rides, setRides] = useState<Booking[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Booking | null>(null)

  useEffect(() => {
    passengerApi
      .rides()
      .then((res) => setRides(res.rides))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load ride history.'))
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--nr-text)] sm:text-3xl">
            My rides
          </h1>
          <p className="mt-1 text-sm text-[var(--nr-muted)]">
            View active trips, completed journeys, and fare receipts.
          </p>
        </div>
        <Link to="/ride">
          <Button size="sm">
            Book a ride
            <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>
      </div>

      {error && (
        <StatusBanner variant="warning" className="mt-6">
          {error}
        </StatusBanner>
      )}

      {loading ? (
        <div className="flex h-56 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-[var(--nr-muted)]" />
        </div>
      ) : rides.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            icon={<Car className="h-6 w-6" />}
            title="No rides yet"
            description="When you book a ride with NextRide AI, your trips and fare details will appear here."
            action={
              <Link to="/ride">
                <Button>Book your first ride</Button>
              </Link>
            }
          />
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {rides.map((ride) => (
            <button
              key={ride.id}
              type="button"
              onClick={() => setSelected(ride)}
              className="flex w-full flex-col gap-4 rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5 text-left transition hover:border-[var(--nr-border-strong)] hover:shadow-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={ride.status} />
                  <span className="text-xs font-medium text-[var(--nr-muted)]">
                    {ride.booking_code} · {formatCategoryLabel(ride.category)}
                  </span>
                  <span className="text-xs text-[var(--nr-muted)]">
                    {formatDateTime(ride.created_at)}
                  </span>
                </div>
                <div className="space-y-1">
                  <p className="flex items-center gap-2 text-sm font-medium text-[var(--nr-text)]">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-neutral-950" />
                    <span className="truncate">{ride.pickup.address}</span>
                  </p>
                  <p className="flex items-center gap-2 text-sm text-[var(--nr-secondary)]">
                    <span className="h-2 w-2 shrink-0 rounded-[2px] bg-emerald-600" />
                    <span className="truncate">{ride.destination.address}</span>
                  </p>
                </div>
              </div>

              <div className="shrink-0 text-left sm:text-right">
                <p className="text-lg font-bold text-[var(--nr-text)]">
                  {formatCurrency(ride.fare_final ?? ride.fare_estimated, ride.currency)}
                </p>
                <p className="text-xs text-[var(--nr-muted)]">
                  {formatDistance(ride.distance_km)} · {formatDuration(ride.duration_min)}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Ride ${selected.booking_code}` : 'Ride details'}
      >
        {selected && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <StatusBadge status={selected.status} />
              <span className="text-xl font-bold text-[var(--nr-text)]">
                {formatCurrency(selected.fare_final ?? selected.fare_estimated, selected.currency)}
              </span>
            </div>

            <div className="space-y-2.5 rounded-xl bg-[var(--nr-bg)] p-4 text-sm">
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nr-text)]" />
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-[var(--nr-muted)]">Pickup</p>
                  <p className="font-medium text-[var(--nr-text)]">{selected.pickup.address}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-[var(--nr-muted)]">
                    Destination
                  </p>
                  <p className="font-medium text-[var(--nr-text)]">{selected.destination.address}</p>
                </div>
              </div>
            </div>

            {selected.driver && (
              <div className="rounded-xl border border-[var(--nr-border)] p-3.5 text-sm">
                <p className="text-xs font-medium text-[var(--nr-muted)]">Driver</p>
                <p className="mt-0.5 font-semibold text-[var(--nr-text)]">{selected.driver.name}</p>
                <p className="text-xs text-[var(--nr-secondary)]">
                  {selected.driver.vehicle_model} · {selected.driver.vehicle_plate}
                </p>
              </div>
            )}

            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--nr-muted)]">
                <Clock className="h-3.5 w-3.5" />
                Timeline
              </p>
              <div className="space-y-2 border-l-2 border-[var(--nr-border)] pl-3.5 text-xs">
                {selected.status_history.map((h, i) => (
                  <div key={i}>
                    <p className="font-medium text-[var(--nr-text)]">{h.note}</p>
                    <p className="text-[var(--nr-muted)]">{formatDateTime(h.timestamp)}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
