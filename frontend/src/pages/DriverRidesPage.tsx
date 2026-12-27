import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Clock, RefreshCw } from 'lucide-react'
import { useDriver } from '../context/DriverContext'
import type { Booking } from '../types'
import {
  formatCategoryLabel,
  formatCurrency,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatKolkataDate,
  formatKolkataTime,
  formatTripTypeLabel,
  getLegContext,
} from '../utils/format'
import { Badge, StatusBadge } from '../components/common/Badge'
import { Button } from '../components/common/Button'
import { EmptyState, Modal, StatusBanner } from '../components/common/Feedback'

type StatusFilter = 'all' | 'completed' | 'cancelled'
type TypeFilter = 'all' | 'direct' | 'metro' | 'two_stage'

function matchesType(ride: Booking, filter: TypeFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'metro') {
    return ride.trip_type === 'metro_first_mile' || ride.trip_type === 'metro_last_mile'
  }
  if (filter === 'two_stage') {
    return ride.trip_type === 'two_stage_leg_1' || ride.trip_type === 'two_stage_leg_2'
  }
  return ride.trip_type === 'standard' || !ride.trip_type
}

export function DriverRidesPage() {
  const { rides, ridesLoading, ridesError, refreshRides } = useDriver()
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [selected, setSelected] = useState<Booking | null>(null)

  const filtered = useMemo(() => {
    return rides.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false
      return matchesType(r, typeFilter)
    })
  }, [rides, statusFilter, typeFilter])

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-tight text-[var(--nr-text)]">Trips</h1>
          <p className="mt-1.5 text-sm text-[var(--nr-secondary)]">
            Completed and cancelled trips assigned to your account (latest 50, IST)
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void refreshRides()}
          className="min-h-[40px]"
        >
          <RefreshCw className="h-4 w-4" strokeWidth={1.5} />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar" role="group" aria-label="Filter by status">
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'completed', label: 'Completed' },
              { key: 'cancelled', label: 'Cancelled' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setStatusFilter(item.key)}
              className={`min-h-[36px] shrink-0 rounded-[8px] px-3.5 text-xs font-medium transition-colors ${
                statusFilter === item.key
                  ? 'bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]'
                  : 'border border-[var(--nr-border)] bg-[var(--nr-card)] text-[var(--nr-secondary)] hover:text-[var(--nr-text)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar" role="group" aria-label="Filter by ride type">
          {(
            [
              { key: 'all', label: 'All types' },
              { key: 'direct', label: 'Direct' },
              { key: 'metro', label: 'Metro + Ride' },
              { key: 'two_stage', label: 'Two-Stage' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTypeFilter(item.key)}
              className={`min-h-[36px] shrink-0 rounded-[8px] px-3 text-xs font-medium transition-colors ${
                typeFilter === item.key
                  ? 'bg-[var(--nr-raised)] text-[var(--nr-text)] ring-1 ring-white/[0.16]'
                  : 'border border-[var(--nr-border)] bg-[var(--nr-card)] text-[var(--nr-muted)] hover:text-[var(--nr-text)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {ridesError && (
        <StatusBanner variant="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{ridesError}</span>
            <button
              type="button"
              onClick={() => void refreshRides()}
              className="font-medium underline"
            >
              Retry
            </button>
          </div>
        </StatusBanner>
      )}

      {ridesLoading ? (
        <div className="space-y-3" aria-label="Loading trip history">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)]"
            />
          ))}
        </div>
      ) : ridesError ? null : filtered.length === 0 ? (
        <EmptyState
          icon={<Clock className="h-5 w-5" strokeWidth={1.5} />}
          title={rides.length === 0 ? 'No trip history yet' : 'No matching trips'}
          description={
            rides.length === 0
              ? 'Completed and cancelled rides assigned to your account will appear here.'
              : 'Try clearing a status or ride-type filter to see other trips.'
          }
          action={
            rides.length === 0 ? (
              <Link to="/driver">
                <Button>Go to Drive</Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((ride) => {
            const leg = getLegContext(ride.trip_type)
            return (
              <button
                key={ride.id}
                type="button"
                onClick={() => setSelected(ride)}
                className="flex w-full flex-col gap-4 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-4 text-left transition-colors hover:border-[var(--nr-border-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nr-accent)] sm:flex-row sm:items-center sm:justify-between sm:p-5"
              >
                <div className="min-w-0 flex-1 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={ride.status} />
                    {leg.isMultimodal && (
                      <Badge variant={leg.isPrimaryVariant}>{leg.badge}</Badge>
                    )}
                    <span className="font-mono text-xs text-[var(--nr-secondary)] tabular-nums">
                      {ride.booking_code}
                    </span>
                    <span className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                      {formatKolkataDate(ride.completed_at || ride.updated_at)} ·{' '}
                      {formatKolkataTime(ride.completed_at || ride.updated_at)}
                    </span>
                  </div>

                  {/* Signature route line */}
                  <div className="flex gap-2.5">
                    <div className="flex flex-col items-center pt-1.5" aria-hidden="true">
                      <span className="h-2 w-2 rounded-full bg-[#4cc38a]" />
                      <span className="my-1 w-px flex-1 bg-[var(--nr-border-strong)]" />
                      <span className="h-2 w-2 rounded-[2px] bg-[#e5484d]" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="truncate text-sm font-medium text-[var(--nr-text)]">
                        {ride.pickup.address}
                      </p>
                      <p className="truncate text-sm text-[var(--nr-secondary)]">
                        {ride.destination.address}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="shrink-0 text-left sm:text-right">
                  <p className="font-mono text-lg font-medium text-[var(--nr-text)] tabular-nums">
                    {formatCurrency(ride.fare_final ?? ride.fare_estimated, ride.currency)}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                    {formatDistance(ride.distance_km)} · {formatDuration(ride.duration_min)}
                  </p>
                </div>
              </button>
            )
          })}
        </div>
      )}

      {/* Detail Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Trip ${selected.booking_code}` : 'Trip details'}
      >
        {selected && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={selected.status} />
                <Badge variant="neutral">{formatTripTypeLabel(selected.trip_type)}</Badge>
              </div>
              <span className="font-mono text-xl font-medium text-[var(--nr-text)] tabular-nums">
                {formatCurrency(
                  selected.fare_final ?? selected.fare_estimated,
                  selected.currency
                )}
              </span>
            </div>

            <div className="flex gap-3 rounded-xl border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] p-4">
              <div className="flex flex-col items-center pt-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-[#4cc38a]" />
                <span className="my-1 w-px flex-1 bg-[var(--nr-border-strong)]" />
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[#e5484d]" />
              </div>
              <div className="min-w-0 flex-1 space-y-3 text-sm">
                <div>
                  <p className="text-xs text-[var(--nr-muted)]">
                    {getLegContext(selected.trip_type).pickupRole}
                  </p>
                  <p className="mt-0.5 break-words font-medium text-[var(--nr-text)]">
                    {selected.pickup.address}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--nr-muted)]">
                    {getLegContext(selected.trip_type).dropRole}
                  </p>
                  <p className="mt-0.5 break-words font-medium text-[var(--nr-text)]">
                    {selected.destination.address}
                  </p>
                </div>
              </div>
            </div>

            <p className="font-mono text-xs text-[var(--nr-secondary)] tabular-nums">
              {formatCategoryLabel(selected.category)} · {formatDistance(selected.distance_km)} ·{' '}
              {formatDuration(selected.duration_min)} · Gross fare (est.)
            </p>

            {selected.passenger && (
              <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-raised)] p-3.5 text-sm">
                <p className="text-xs text-[var(--nr-muted)]">Passenger</p>
                <p className="mt-0.5 font-medium text-[var(--nr-text)]">{selected.passenger.name}</p>
              </div>
            )}

            {selected.cancel_reason && (
              <div className="rounded-[10px] border border-[#e5484d]/25 bg-[#e5484d]/[0.08] px-3.5 py-2.5 text-xs text-[var(--nr-negative-text)]">
                Reason: {selected.cancel_reason}
              </div>
            )}

            {selected.status_history && selected.status_history.length > 0 && (
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[var(--nr-secondary)]">
                  <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Timeline (IST)
                </p>
                <div className="space-y-2 border-l border-[var(--nr-border-mid)] pl-3.5 text-xs">
                  {selected.status_history.map((h, i) => (
                    <div key={i}>
                      <p className="font-medium text-[var(--nr-text)]">{h.note}</p>
                      <p className="font-mono text-[var(--nr-muted)] tabular-nums">
                        {formatDateTime(h.timestamp)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
