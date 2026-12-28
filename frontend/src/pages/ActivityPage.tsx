import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Bike,
  Car,
  CarFront,
  Clock,
  Crown,
  Loader2,
  MapPin,
  RotateCcw,
  Split,
  Star,
  TrainFront,
} from 'lucide-react'
import { usePassengerActiveRide } from '../context/PassengerActiveRideContext'
import { useToast } from '../context/ToastContext'
import { reviewApi } from '../services/aiApi'
import { metroApi } from '../services/metroApi'
import { passengerApi, rideApi } from '../services/rideApi'
import { twoStageApi } from '../services/twoStageApi'
import type { Booking, LocationPoint, RideCategoryId } from '../types'
import type { EligibleReviewRide, RideReview } from '../types/ai'
import type { Journey } from '../types/metro'
import type { TwoStageJourney } from '../types/twoStage'
import {
  formatCategoryLabel,
  formatCurrency,
  formatDateTime,
  formatDistance,
  formatDuration,
} from '../utils/format'
import { Badge, StatusBadge } from '../components/common/Badge'
import { Button } from '../components/common/Button'
import { EmptyState, Modal, StatusBanner } from '../components/common/Feedback'
import { PassengerAppShell } from '../components/layout/PassengerAppShell'
import { PostRideReviewModal } from '../components/reviews/PostRideReviewModal'

type FilterKey = 'all' | 'active' | 'completed' | 'cancelled'

type ActivityItem =
  | {
      kind: 'direct'
      id: string
      created_at: string
      statusGroup: 'active' | 'completed' | 'cancelled'
      title: string
      subtitle: string
      pickup: LocationPoint
      destination: LocationPoint
      fare: number
      raw: Booking
    }
  | {
      kind: 'metro'
      id: string
      created_at: string
      statusGroup: 'active' | 'completed' | 'cancelled'
      title: string
      subtitle: string
      pickup: LocationPoint
      destination: LocationPoint
      fare: number
      raw: Journey
    }
  | {
      kind: 'two_stage'
      id: string
      created_at: string
      statusGroup: 'active' | 'completed' | 'cancelled'
      title: string
      subtitle: string
      pickup: LocationPoint
      destination: LocationPoint
      fare: number
      raw: TwoStageJourney
    }

function CategoryIcon({ id, className }: { id: RideCategoryId; className?: string }) {
  switch (id) {
    case 'bike':
      return <Bike className={className} strokeWidth={1.5} />
    case 'auto':
      return <CarFront className={className} strokeWidth={1.5} />
    case 'economy':
      return <Car className={className} strokeWidth={1.5} />
    case 'premium':
      return <Crown className={className} strokeWidth={1.5} />
  }
}

function dateBadge(iso: string): { month: string; day: string } {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return { month: '—', day: '—' }
  return {
    month: d.toLocaleString('en-IN', { month: 'short' }),
    day: String(d.getDate()),
  }
}

function shortTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('en-IN', { hour: 'numeric', minute: '2-digit' })
}

function isItemCancellable(item: ActivityItem): boolean {
  if (item.kind === 'direct') {
    return (
      item.raw.status === 'scheduled' ||
      item.raw.status === 'requested' ||
      item.raw.status === 'assigned' ||
      item.raw.status === 'accepted'
    )
  }
  if (item.kind === 'metro') {
    return (
      item.statusGroup === 'active' &&
      item.raw.status !== 'last_mile_in_progress'
    )
  }
  return (
    item.statusGroup === 'active' &&
    item.raw.status !== 'second_stage_in_progress'
  )
}

export function ActivityPage() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const { refreshActiveRide } = usePassengerActiveRide()
  const [filter, setFilter] = useState<FilterKey>('all')
  const [directRides, setDirectRides] = useState<Booking[]>([])
  const [metroJourneys, setMetroJourneys] = useState<Journey[]>([])
  const [twoStageJourneys, setTwoStageJourneys] = useState<TwoStageJourney[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<ActivityItem | null>(null)
  const [cancelTarget, setCancelTarget] = useState<ActivityItem | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [reviewsByBooking, setReviewsByBooking] = useState<Record<string, RideReview>>({})
  const [reviewTarget, setReviewTarget] = useState<EligibleReviewRide | null>(null)
  const cancellingRef = useRef(false)

  const loadActivity = useCallback(async () => {
    try {
      const [r, m, t, revRes] = await Promise.all([
        passengerApi.rides(),
        metroApi.listJourneys().catch(() => ({ active_journey: null, journeys: [] })),
        twoStageApi.listJourneys().catch(() => ({ active_journey: null, journeys: [] })),
        reviewApi.list().catch(() => ({ reviews: [] })),
      ])
      setDirectRides(r.rides)
      setMetroJourneys(m.journeys || [])
      setTwoStageJourneys(t.journeys || [])
      const map: Record<string, RideReview> = {}
      for (const rv of revRes.reviews || []) map[rv.booking_id] = rv
      setReviewsByBooking(map)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load activity')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadActivity()
  }, [loadActivity])

  const items = useMemo<ActivityItem[]>(() => {
    const out: ActivityItem[] = []
    for (const r of directRides) {
      if (
        r.trip_type === 'metro_first_mile' ||
        r.trip_type === 'metro_last_mile' ||
        r.trip_type === 'two_stage_leg_1' ||
        r.trip_type === 'two_stage_leg_2'
      ) {
        continue
      }
      out.push({
        kind: 'direct',
        id: r.id,
        created_at: r.created_at,
        statusGroup:
          r.status === 'completed'
            ? 'completed'
            : r.status === 'cancelled'
              ? 'cancelled'
              : 'active',
        title: r.destination.address.split(',')[0],
        subtitle: `${formatCategoryLabel(r.category)} · ${shortTime(r.created_at)}`,
        pickup: r.pickup,
        destination: r.destination,
        fare: r.fare_final ?? r.fare_estimated,
        raw: r,
      })
    }
    for (const j of metroJourneys) {
      out.push({
        kind: 'metro',
        id: j.id,
        created_at: j.created_at,
        statusGroup:
          j.status === 'completed'
            ? 'completed'
            : j.status === 'cancelled'
              ? 'cancelled'
              : 'active',
        title: j.destination.address.split(',')[0],
        subtitle: `Metro + Ride · ${shortTime(j.created_at)}`,
        pickup: j.pickup,
        destination: j.destination,
        fare: j.plan.total_fare,
        raw: j,
      })
    }
    for (const t of twoStageJourneys) {
      out.push({
        kind: 'two_stage',
        id: t.id,
        created_at: t.created_at,
        statusGroup:
          t.status === 'completed'
            ? 'completed'
            : t.status === 'cancelled' || t.status === 'allocation_failed'
              ? 'cancelled'
              : 'active',
        title: t.destination.address.split(',')[0],
        subtitle: `Two-Stage Ride · ${shortTime(t.created_at)}`,
        pickup: t.pickup,
        destination: t.destination,
        fare: t.plan.combined_fare,
        raw: t,
      })
    }
    return out.sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
  }, [directRides, metroJourneys, twoStageJourneys])

  const filtered = filter === 'all' ? items : items.filter((i) => i.statusGroup === filter)

  const handleRebook = (item: ActivityItem) => {
    navigate('/ride', {
      state: {
        pendingBooking: {
          pickup: item.pickup,
          destination: item.destination,
          category: item.kind === 'direct' ? item.raw.category : 'economy',
          journeyMode: item.kind,
        },
      },
    })
  }

  const handleOpenActiveRide = (item: ActivityItem) => {
    setSelected(null)
    if (item.kind === 'direct') {
      navigate(`/ride/active/${item.id}`, { state: { activeRide: item.raw } })
    } else if (item.kind === 'metro') {
      navigate('/ride/active', { state: { activeJourney: item.raw } })
    } else {
      navigate('/ride/active', { state: { activeTwoStage: item.raw } })
    }
  }

  const handleConfirmCancel = async () => {
    if (!cancelTarget || cancellingRef.current) return
    cancellingRef.current = true
    setCancellingId(cancelTarget.id)
    try {
      if (cancelTarget.kind === 'direct') {
        const res = await rideApi.cancel(cancelTarget.id, 'Cancelled by passenger')
        setDirectRides((prev) =>
          prev.map((r) => (r.id === cancelTarget.id ? res.booking : r))
        )
        setSelected((prev) =>
          prev && prev.kind === 'direct' && prev.id === cancelTarget.id
            ? { ...prev, statusGroup: 'cancelled', raw: res.booking }
            : prev
        )
      } else if (cancelTarget.kind === 'metro') {
        const res = await metroApi.cancelJourney(cancelTarget.id, 'Cancelled by passenger')
        setMetroJourneys((prev) =>
          prev.map((j) => (j.id === cancelTarget.id ? res.journey : j))
        )
        setSelected((prev) =>
          prev && prev.kind === 'metro' && prev.id === cancelTarget.id
            ? { ...prev, statusGroup: 'cancelled', raw: res.journey }
            : prev
        )
      } else {
        const res = await twoStageApi.cancelJourney(cancelTarget.id, 'Cancelled by passenger')
        setTwoStageJourneys((prev) =>
          prev.map((t) => (t.id === cancelTarget.id ? res.journey : t))
        )
        setSelected((prev) =>
          prev && prev.kind === 'two_stage' && prev.id === cancelTarget.id
            ? { ...prev, statusGroup: 'cancelled', raw: res.journey }
            : prev
        )
      }
      setCancelTarget(null)
      await refreshActiveRide()
      showToast(
        cancelTarget.kind === 'direct' ? 'Ride cancelled.' : 'Journey cancelled.',
        'info'
      )
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to cancel booking.', 'error')
      await loadActivity()
    } finally {
      cancellingRef.current = false
      setCancellingId(null)
    }
  }

  return (
    <PassengerAppShell>
      <div className="mx-auto max-w-4xl px-4 pt-6 sm:px-6 md:pt-10 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-medium tracking-tight text-[var(--nr-text)]">Activity</h1>
            <p className="mt-1.5 text-sm text-[var(--nr-secondary)]">
              Direct, Metro + Ride, and Two-Stage trips
            </p>
          </div>
          <Link to="/ride">
            <Button size="sm">New ride</Button>
          </Link>
        </div>

        {/* Filter tabs */}
        <div className="mt-6 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'active', label: 'Active' },
              { key: 'completed', label: 'Completed' },
              { key: 'cancelled', label: 'Cancelled' },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`shrink-0 rounded-[8px] px-3.5 py-1.5 text-xs font-medium transition-colors ${
                filter === f.key
                  ? 'bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]'
                  : 'border border-[var(--nr-border)] bg-[var(--nr-card)] text-[var(--nr-secondary)] hover:text-[var(--nr-text)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {error && (
          <StatusBanner variant="warning" className="mt-5">
            {error}
          </StatusBanner>
        )}

        {loading ? (
          <div className="flex h-56 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--nr-muted)]" strokeWidth={1.5} />
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              icon={<Car className="h-5 w-5" strokeWidth={1.5} />}
              title={filter === 'all' ? 'No trips yet' : `No ${filter} trips`}
              description="When you book a ride with NextRide AI, your real trip history and fare estimates will appear here."
              action={
                <Link to="/ride">
                  <Button>Plan your first ride</Button>
                </Link>
              }
            />
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {filtered.map((item) => {
              const db = dateBadge(item.created_at)
              return (
                <div key={`${item.kind}-${item.id}`} className="flex items-start gap-3 sm:gap-4">
                  <div className="w-11 shrink-0 pt-3 text-center">
                    <p className="text-xs text-[var(--nr-muted)]">{db.month}</p>
                    <p className="font-mono text-base font-medium text-[var(--nr-text)] tabular-nums">
                      {db.day}
                    </p>
                  </div>

                  <div className="min-w-0 flex-1 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-4 transition-colors hover:border-[var(--nr-border-strong)]">
                    <button
                      type="button"
                      onClick={() => setSelected(item)}
                      className="flex w-full items-start gap-3 text-left"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border-subtle)] bg-[var(--nr-raised)] text-[var(--nr-secondary)]">
                        {item.kind === 'metro' ? (
                          <TrainFront className="h-[18px] w-[18px]" strokeWidth={1.5} />
                        ) : item.kind === 'two_stage' ? (
                          <Split className="h-[18px] w-[18px]" strokeWidth={1.5} />
                        ) : (
                          <CategoryIcon id={item.raw.category} className="h-[18px] w-[18px]" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-[var(--nr-muted)]">{item.subtitle}</p>
                        <p className="mt-0.5 truncate text-base font-medium text-[var(--nr-text)]">
                          {item.title}
                        </p>
                        <p className="mt-1 font-mono text-sm font-medium text-[var(--nr-text)] tabular-nums">
                          {formatCurrency(item.fare)}
                        </p>
                      </div>
                      <div className="shrink-0">
                        {item.kind === 'direct' ? (
                          <StatusBadge status={item.raw.status} />
                        ) : (
                          <Badge
                            variant={
                              item.statusGroup === 'completed'
                                ? 'success'
                                : item.statusGroup === 'cancelled'
                                  ? 'danger'
                                  : 'info'
                            }
                          >
                            {item.statusGroup === 'completed'
                              ? 'Completed'
                              : item.statusGroup === 'cancelled'
                                ? 'Cancelled'
                                : 'Active'}
                          </Badge>
                        )}
                      </div>
                    </button>

                    <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[var(--nr-border-subtle)] pt-3">
                      {item.statusGroup === 'active' ? (
                        <button
                          type="button"
                          onClick={() => handleOpenActiveRide(item)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--nr-accent)] px-3 text-xs font-medium text-[var(--nr-accent-fg)] transition-colors hover:bg-[var(--nr-accent-hover)]"
                        >
                          View active ride
                          <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRebook(item)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] px-3 text-xs font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-hover)]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                          Rebook
                        </button>
                      )}
                      {isItemCancellable(item) && (
                        <button
                          type="button"
                          disabled={cancellingId === item.id}
                          onClick={() => setCancelTarget(item)}
                          className="inline-flex h-8 items-center rounded-[8px] border border-[#e5484d]/30 bg-[#e5484d]/10 px-3 text-xs font-medium text-[var(--nr-negative-text)] transition-colors hover:bg-[#e5484d]/20 disabled:opacity-50"
                        >
                          {item.kind === 'direct' ? 'Cancel ride' : 'Cancel journey'}
                        </button>
                      )}
                      {item.statusGroup === 'completed' && (
                        reviewsByBooking[item.id] ? (
                          <span className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-[#e5a93b]/30 bg-[#e5a93b]/10 px-2.5 text-xs font-medium text-[var(--nr-warning-text)]">
                            <Star className="h-3.5 w-3.5 fill-[#e5a93b]" strokeWidth={1.5} />
                            Rated {reviewsByBooking[item.id].rating}/5
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setReviewTarget(
                                item.kind === 'direct'
                                  ? {
                                      booking_id: item.raw.id,
                                      booking_code: item.raw.booking_code,
                                      trip_type: item.raw.trip_type,
                                      category: item.raw.category,
                                      pickup_address: item.raw.pickup.address,
                                      destination_address: item.raw.destination.address,
                                      fare_final: item.raw.fare_final ?? item.raw.fare_estimated,
                                      currency: item.raw.currency,
                                      completed_at: item.raw.completed_at || item.raw.updated_at,
                                      driver_name: item.raw.driver?.name || null,
                                      vehicle_model: item.raw.driver?.vehicle_model || null,
                                      vehicle_plate: item.raw.driver?.vehicle_plate || null,
                                    }
                                  : {
                                      booking_id: item.raw.id,
                                      booking_code: item.raw.journey_code,
                                      trip_type:
                                        item.kind === 'two_stage'
                                          ? 'two_stage_remote'
                                          : 'metro_assisted',
                                      category: item.raw.road_category,
                                      pickup_address: item.pickup.address,
                                      destination_address: item.destination.address,
                                      fare_final: item.fare,
                                      currency: 'INR',
                                      completed_at: item.raw.completed_at || item.raw.updated_at,
                                      driver_name: null,
                                      vehicle_model: null,
                                      vehicle_plate: null,
                                    }
                              )
                            }
                            className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-[#e5a93b]/35 bg-[#e5a93b]/10 px-3 text-xs font-medium text-[var(--nr-warning-text)] transition-colors hover:bg-[#e5a93b]/20"
                          >
                            <Star className="h-3.5 w-3.5" strokeWidth={1.5} />
                            {item.kind === 'direct' ? 'Rate ride' : 'Rate journey'}
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => setSelected(item)}
                        className="text-xs font-medium text-[var(--nr-secondary)] transition-colors hover:text-[var(--nr-text)]"
                      >
                        View details
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={
          selected
            ? selected.kind === 'direct'
              ? `Ride ${selected.raw.booking_code}`
              : selected.kind === 'metro'
                ? `Journey ${selected.raw.journey_code}`
                : `Two-Stage ${selected.raw.journey_code}`
            : 'Trip details'
        }
      >
        {selected && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              {selected.kind === 'direct' ? (
                <StatusBadge status={selected.raw.status} />
              ) : (
                <Badge
                  variant={
                    selected.statusGroup === 'completed'
                      ? 'success'
                      : selected.statusGroup === 'cancelled'
                        ? 'danger'
                        : 'info'
                  }
                >
                  {selected.raw.status.replace(/_/g, ' ')}
                </Badge>
              )}
              <span className="font-mono text-xl font-medium text-[var(--nr-text)] tabular-nums">
                {formatCurrency(selected.fare)}
              </span>
            </div>

            <div className="space-y-3 rounded-xl border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] p-4 text-sm">
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nr-positive-text)]" strokeWidth={1.5} />
                <div>
                  <p className="text-xs text-[var(--nr-muted)]">Pickup</p>
                  <p className="font-medium text-[var(--nr-text)]">{selected.pickup.address}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nr-negative-text)]" strokeWidth={1.5} />
                <div>
                  <p className="text-xs text-[var(--nr-muted)]">Destination</p>
                  <p className="font-medium text-[var(--nr-text)]">{selected.destination.address}</p>
                </div>
              </div>
            </div>

            {selected.kind === 'direct' && (
              <>
                <p className="font-mono text-xs text-[var(--nr-secondary)] tabular-nums">
                  {formatDistance(selected.raw.distance_km)} ·{' '}
                  {formatDuration(selected.raw.duration_min)} ·{' '}
                  {formatCategoryLabel(selected.raw.category)}
                </p>
                {selected.raw.driver && (
                  <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-raised)] p-3.5 text-sm">
                    <p className="text-xs text-[var(--nr-muted)]">Driver</p>
                    <p className="mt-0.5 font-medium text-[var(--nr-text)]">{selected.raw.driver.name}</p>
                    <p className="text-xs text-[var(--nr-secondary)]">
                      {selected.raw.driver.vehicle_model} · {selected.raw.driver.vehicle_plate}
                    </p>
                  </div>
                )}
                <div>
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[var(--nr-secondary)]">
                    <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Timeline
                  </p>
                  <div className="space-y-2 border-l border-[var(--nr-border-mid)] pl-3.5 text-xs">
                    {selected.raw.status_history.map((h, i) => (
                      <div key={i}>
                        <p className="font-medium text-[var(--nr-text)]">{h.note}</p>
                        <p className="font-mono text-[var(--nr-muted)] tabular-nums">
                          {formatDateTime(h.timestamp)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {selected.kind === 'metro' && (
              <div className="space-y-2 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-raised)] p-3.5 text-xs text-[var(--nr-secondary)]">
                <p className="tabular-nums">
                  <span className="text-[var(--nr-text)]">1. First-mile:</span>{' '}
                  {selected.raw.plan.origin_station.name} (
                  {formatCurrency(selected.raw.plan.first_mile.estimated_fare)})
                </p>
                <p className="tabular-nums">
                  <span className="text-[var(--nr-text)]">2. Metro:</span>{' '}
                  {selected.raw.plan.origin_station.name} →{' '}
                  {selected.raw.plan.destination_station.name} (
                  {formatCurrency(selected.raw.plan.metro.fare_inr)})
                </p>
                <p className="tabular-nums">
                  <span className="text-[var(--nr-text)]">3. Last-mile:</span> to final destination (
                  {formatCurrency(selected.raw.plan.last_mile.estimated_fare)})
                </p>
              </div>
            )}

            {selected.kind === 'two_stage' && (
              <div className="space-y-2 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-raised)] p-3.5 text-xs text-[var(--nr-secondary)]">
                <p>
                  <span className="text-[var(--nr-text)]">Transfer hub:</span>{' '}
                  {selected.raw.plan.intermediate_point.name}
                </p>
                <p className="tabular-nums">
                  <span className="text-[var(--nr-text)]">Stage 1:</span>{' '}
                  {formatCurrency(selected.raw.plan.stage_1.estimated_fare)}
                </p>
                <p className="tabular-nums">
                  <span className="text-[var(--nr-text)]">Stage 2:</span>{' '}
                  {formatCurrency(selected.raw.plan.stage_2.estimated_fare)}
                </p>
              </div>
            )}

            <div className="flex flex-col gap-2">
              {selected.statusGroup === 'active' ? (
                <Button fullWidth onClick={() => handleOpenActiveRide(selected)}>
                  View active ride
                  <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                </Button>
              ) : (
                <Button fullWidth onClick={() => handleRebook(selected)}>
                  <RotateCcw className="h-4 w-4" strokeWidth={1.5} />
                  Rebook this trip
                </Button>
              )}
              {isItemCancellable(selected) && (
                <Button
                  variant="danger"
                  fullWidth
                  loading={cancellingId === selected.id}
                  disabled={cancellingId === selected.id}
                  onClick={() => setCancelTarget(selected)}
                >
                  {selected.kind === 'direct' ? 'Cancel ride' : 'Cancel journey'}
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => {
          if (!cancellingRef.current) setCancelTarget(null)
        }}
        title={
          cancelTarget?.kind === 'direct' ? 'Cancel this ride?' : 'Cancel this journey?'
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--nr-secondary)]">
            {cancelTarget?.kind === 'direct'
              ? 'This will stop driver matching and cancel your ride booking.'
              : 'This will cancel the journey and any linked legs that have not yet started.'}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              disabled={Boolean(cancellingId)}
              onClick={() => setCancelTarget(null)}
            >
              Keep {cancelTarget?.kind === 'direct' ? 'ride' : 'journey'}
            </Button>
            <Button
              variant="danger"
              loading={Boolean(cancellingId)}
              onClick={handleConfirmCancel}
            >
              Confirm cancel
            </Button>
          </div>
        </div>
      </Modal>
      <PostRideReviewModal
        open={Boolean(reviewTarget)}
        ride={reviewTarget}
        source="activity"
        onClose={() => setReviewTarget(null)}
        onSkip={() => setReviewTarget(null)}
        onSubmitted={(rev) => {
          setReviewsByBooking((prev) => ({ ...prev, [rev.booking_id]: rev }))
          setReviewTarget(null)
          showToast('Review saved. Thank you!', 'success')
        }}
      />
    </PassengerAppShell>
  )
}
