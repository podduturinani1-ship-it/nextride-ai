import { useMemo, useState } from 'react'
import { IndianRupee, RefreshCw } from 'lucide-react'
import { useDriver } from '../context/DriverContext'
import {
  formatCategoryLabel,
  formatCurrency,
  formatDistance,
  formatDuration,
  formatKolkataDate,
  formatKolkataTime,
  formatTripTypeLabel,
  isTodayKolkata,
  isWithinDaysKolkata,
} from '../utils/format'
import { Badge } from '../components/common/Badge'
import { Button } from '../components/common/Button'
import { EmptyState, StatusBanner } from '../components/common/Feedback'

type DateFilter = 'today' | '7d' | 'all'

export function DriverEarningsPage() {
  const { earnings, earningsError, rides, ridesError, ridesLoading, refreshAll } = useDriver()
  const [dateFilter, setDateFilter] = useState<DateFilter>('all')

  const completedRides = useMemo(
    () => rides.filter((r) => r.status === 'completed'),
    [rides]
  )

  const filteredRides = useMemo(() => {
    if (dateFilter === 'today') {
      return completedRides.filter((r) => isTodayKolkata(r.completed_at || r.updated_at))
    }
    if (dateFilter === '7d') {
      return completedRides.filter((r) => isWithinDaysKolkata(r.completed_at || r.updated_at, 7))
    }
    return completedRides
  }, [completedRides, dateFilter])

  const filteredGross = useMemo(
    () => filteredRides.reduce((sum, r) => sum + (r.fare_final ?? r.fare_estimated ?? 0), 0),
    [filteredRides]
  )

  const todayGross = useMemo(
    () =>
      completedRides
        .filter((r) => isTodayKolkata(r.completed_at || r.updated_at))
        .reduce((sum, r) => sum + (r.fare_final ?? r.fare_estimated ?? 0), 0),
    [completedRides]
  )

  const todayCount = useMemo(
    () => completedRides.filter((r) => isTodayKolkata(r.completed_at || r.updated_at)).length,
    [completedRides]
  )

  const hasError = Boolean(earningsError || ridesError)
  const isLoading = !earnings && ridesLoading && !hasError

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-tight text-[var(--nr-text)]">Earnings</h1>
          <p className="mt-1.5 text-sm text-[var(--nr-secondary)]">
            Gross fares from completed rides (prototype estimate, not net payout)
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void refreshAll()}
          className="min-h-[40px]"
        >
          <RefreshCw className="h-4 w-4" strokeWidth={1.5} />
          Refresh
        </Button>
      </div>

      {hasError && (
        <StatusBanner variant="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{earningsError || ridesError}</span>
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="font-medium underline"
            >
              Retry
            </button>
          </div>
        </StatusBanner>
      )}

      {/* Summary figures (never render fake ₹0 when request failed) */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Loading earnings">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-[104px] rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5"
            >
              <div className="h-3.5 w-24 rounded bg-[var(--nr-raised)]" />
              <div className="mt-4 h-7 w-32 rounded bg-[var(--nr-raised)]" />
            </div>
          ))}
        </div>
      ) : (
        !hasError && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5">
              <p className="text-xs text-[var(--nr-muted)]">Today gross fares (IST)</p>
              <p className="mt-2 font-mono text-[28px] font-medium leading-none text-[var(--nr-text)] tabular-nums">
                {formatCurrency(todayGross)}
              </p>
              <p className="mt-2 text-xs text-[var(--nr-secondary)]">
                {todayCount} completed {todayCount === 1 ? 'ride' : 'rides'}
              </p>
            </div>

            <div className="rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5">
              <p className="text-xs text-[var(--nr-muted)]">All-time gross fares</p>
              <p className="mt-2 font-mono text-[28px] font-medium leading-none text-[var(--nr-text)] tabular-nums">
                {formatCurrency(earnings?.total_earnings ?? 0, earnings?.currency || 'INR')}
              </p>
              <p className="mt-2 text-xs text-[var(--nr-secondary)]">
                {earnings?.completed_rides ?? 0} completed{' '}
                {(earnings?.completed_rides ?? 0) === 1 ? 'ride' : 'rides'}
              </p>
            </div>

            <div className="rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5">
              <p className="text-xs text-[var(--nr-muted)]">Average gross fare</p>
              <p className="mt-2 font-mono text-[28px] font-medium leading-none text-[var(--nr-text)] tabular-nums">
                {formatCurrency(earnings?.average_fare ?? 0, earnings?.currency || 'INR')}
              </p>
              <p className="mt-2 font-mono text-xs text-[var(--nr-secondary)] tabular-nums">
                {formatDistance(earnings?.total_distance_km ?? 0)} total
              </p>
            </div>
          </div>
        )
      )}

      {/* Ride-by-ride breakdown */}
      {!hasError && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-medium text-[var(--nr-text)]">Completed rides breakdown</h2>
            <div className="flex gap-2" role="group" aria-label="Filter earnings by date">
              {(
                [
                  { key: 'today', label: 'Today' },
                  { key: '7d', label: 'Last 7 days' },
                  { key: 'all', label: 'All loaded' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setDateFilter(item.key)}
                  className={`min-h-[36px] shrink-0 rounded-[8px] px-3 text-xs font-medium transition-colors ${
                    dateFilter === item.key
                      ? 'bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]'
                      : 'border border-[var(--nr-border)] bg-[var(--nr-card)] text-[var(--nr-secondary)] hover:text-[var(--nr-text)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {!isLoading && filteredRides.length > 0 && (
            <div className="flex items-center justify-between rounded-[10px] border border-[var(--nr-border-subtle)] bg-[var(--nr-card)] px-4 py-2.5 text-xs">
              <span className="text-[var(--nr-secondary)]">
                Showing {filteredRides.length} {filteredRides.length === 1 ? 'ride' : 'rides'}
                {rides.length >= 50 && ' (latest 50 loaded from server)'}
              </span>
              <span className="font-mono font-medium text-[var(--nr-text)] tabular-nums">
                Subtotal: {formatCurrency(filteredGross)}
              </span>
            </div>
          )}

          {isLoading ? (
            <div className="space-y-2">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="h-20 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)]"
                />
              ))}
            </div>
          ) : filteredRides.length === 0 ? (
            <EmptyState
              icon={<IndianRupee className="h-5 w-5" strokeWidth={1.5} />}
              title={dateFilter === 'all' ? 'No completed rides yet' : 'No rides in this period'}
              description="Completed rides and their gross fare estimates will appear here."
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)]">
              {filteredRides.map((ride, index) => (
                <div
                  key={ride.id}
                  className={`flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${
                    index > 0 ? 'border-t border-[var(--nr-border-subtle)]' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[var(--nr-text)] tabular-nums">
                        {ride.booking_code}
                      </span>
                      <Badge variant="neutral">{formatTripTypeLabel(ride.trip_type)}</Badge>
                      <span className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                        {formatKolkataDate(ride.completed_at || ride.updated_at)} ·{' '}
                        {formatKolkataTime(ride.completed_at || ride.updated_at)}
                      </span>
                    </div>
                    <p className="truncate text-sm text-[var(--nr-secondary)]">
                      {ride.pickup.address.split(',')[0]} → {ride.destination.address.split(',')[0]}
                    </p>
                  </div>

                  <div className="shrink-0 text-left sm:text-right">
                    <p className="font-mono text-base font-medium text-[var(--nr-text)] tabular-nums">
                      {formatCurrency(ride.fare_final ?? ride.fare_estimated, ride.currency)}
                    </p>
                    <p className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                      {formatCategoryLabel(ride.category)} · {formatDistance(ride.distance_km)} ·{' '}
                      {formatDuration(ride.duration_min)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          <p className="text-xs text-[var(--nr-muted)]">
            All amounts represent estimated gross fares calculated for completed rides in this
            prototype. No platform fees, taxes, commissions, or payouts are applied.
          </p>
        </section>
      )}
    </div>
  )
}
