import { useState } from 'react'
import {
  CheckCircle2,
  Car,
  MapPin,
  Navigation,
  RefreshCw,
  TrainFront,
  AlertTriangle,
  XCircle,
} from 'lucide-react'
import type { Journey } from '../../types/metro'
import { describeDriverLocation, formatCurrency, formatDuration } from '../../utils/format'
import { Badge } from '../common/Badge'
import { Button } from '../common/Button'
import { Modal, StatusBanner } from '../common/Feedback'

interface ActiveJourneyTrackerProps {
  journey: Journey
  onStartMetro: () => Promise<void>
  onShareLocation: (lat: number, lng: number) => Promise<void>
  onConfirmArrived: () => Promise<void>
  onRequestLastMile: () => Promise<void>
  onCancel: () => Promise<void>
  onPlanAnother: () => void
  busy: string | null
}

const STAGE_LABEL: Record<string, string> = {
  planned: 'Planned',
  awaiting_first_mile_driver: 'Finding first-mile driver',
  first_mile_assigned: 'First-mile driver assigned',
  first_mile_in_progress: 'First-mile in progress',
  awaiting_metro_journey: 'Ready for Metro',
  metro_in_progress: 'Metro leg active',
  approaching_destination_station: 'Approaching station',
  awaiting_last_mile_driver: 'Finding last-mile driver',
  last_mile_assigned: 'Last-mile driver assigned',
  last_mile_in_progress: 'Last-mile in progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

export function ActiveJourneyTracker({
  journey,
  onStartMetro,
  onShareLocation,
  onConfirmArrived,
  onRequestLastMile,
  onCancel,
  onPlanAnother,
  busy,
}: ActiveJourneyTrackerProps) {
  const [locating, setLocating] = useState(false)
  const [gpsNotice, setGpsNotice] = useState<string | null>(null)
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false)

  const fm = journey.first_mile_booking
  const lm = journey.last_mile_booking
  const originSt = journey.plan.origin_station
  const destSt = journey.plan.destination_station
  const isTerminal = journey.status === 'completed' || journey.status === 'cancelled'
  const canCancel = !isTerminal && journey.status !== 'last_mile_in_progress'

  const handleBrowserGps = () => {
    if (!navigator.geolocation) {
      setGpsNotice('Browser Geolocation is not supported. Use manual station arrival confirmation')
      return
    }
    setLocating(true)
    setGpsNotice(null)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await onShareLocation(pos.coords.latitude, pos.coords.longitude)
        } finally {
          setLocating(false)
        }
      },
      () => {
        setLocating(false)
        setGpsNotice(
          'Location permission denied or unavailable. Use manual arrival confirmation below'
        )
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  return (
    <div className="animate-fade-up space-y-3.5 rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
            Journey {journey.journey_code}
          </p>
          <h2 className="mt-1 text-lg font-medium text-[var(--nr-text)]">
            {STAGE_LABEL[journey.status] || journey.status}
          </h2>
        </div>
        <Badge
          variant={
            journey.status === 'completed'
              ? 'success'
              : journey.status === 'cancelled'
                ? 'danger'
                : 'info'
          }
        >
          Metro + Ride
        </Badge>
      </div>

      {/* Stage 1: First-mile */}
      <div
        className={`rounded-xl border p-3.5 text-xs ${
          journey.status.startsWith('first_mile') || journey.status === 'awaiting_first_mile_driver'
            ? 'border-[var(--nr-border-focus)] bg-[var(--nr-raised)]'
            : 'border-[var(--nr-border-subtle)] bg-[var(--nr-bg)]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-medium text-[var(--nr-text)]">
            <Car className="h-4 w-4 text-[var(--nr-secondary)]" strokeWidth={1.5} />
            1. First-mile to {originSt.name}
          </span>
          <span className="capitalize text-[var(--nr-muted)]">
            {fm ? fm.status.replace('_', ' ') : '—'}
          </span>
        </div>
        {fm?.driver && (
          <div className="mt-1.5 space-y-0.5 text-[var(--nr-secondary)]">
            <p>
              Driver: <span className="text-[var(--nr-text)]">{fm.driver.name}</span> ·{' '}
              {fm.driver.vehicle_model} ({fm.driver.vehicle_plate})
              {fm.driver.phone_masked && ` · ${fm.driver.phone_masked}`}
            </p>
            {(journey.status === 'first_mile_assigned' || journey.status === 'first_mile_in_progress') && (() => {
              const f = describeDriverLocation(fm.driver.current_location)
              return (
                <p className="text-[11px] text-[var(--nr-muted)]">
                  {f
                    ? `${f.sourceLabel}${f.isStale ? ' · Stale' : ''} · ${f.ageLabel}`
                    : 'Live driver GPS unavailable'}
                </p>
              )
            })()}
          </div>
        )}
        {journey.status === 'awaiting_first_mile_driver' && (
          <p className="mt-1.5 text-[var(--nr-warning-text)]">
            Waiting for a nearby driver.
          </p>
        )}
      </div>

      {/* Stage 2: Metro */}
      <div
        className={`rounded-xl border p-3.5 text-xs ${
          journey.status === 'awaiting_metro_journey' ||
          journey.status === 'metro_in_progress' ||
          journey.status === 'approaching_destination_station'
            ? 'border-[var(--nr-border-focus)] bg-[var(--nr-raised)]'
            : 'border-[var(--nr-border-subtle)] bg-[var(--nr-bg)]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-medium text-[var(--nr-text)]">
            <TrainFront className="h-4 w-4 text-[var(--nr-secondary)]" strokeWidth={1.5} />
            2. Metro: {originSt.name} → {destSt.name}
          </span>
          <span className="font-mono font-medium text-[var(--nr-text)] tabular-nums">
            {formatCurrency(journey.plan.metro.fare_inr)}
          </span>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {journey.plan.metro.segments.map((seg, i) => (
            <span
              key={`${seg.line_id}-${i}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--nr-border)] bg-[var(--nr-card)] px-2 py-0.5 text-xs text-[var(--nr-text)] tabular-nums"
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: seg.color }} />
              {seg.line_name} ({seg.stops_count} stops)
            </span>
          ))}
        </div>

        {journey.status === 'awaiting_metro_journey' && (
          <div className="mt-3">
            <Button
              size="sm"
              fullWidth
              loading={busy === 'start_metro'}
              onClick={() => void onStartMetro()}
            >
              <TrainFront className="h-4 w-4" strokeWidth={1.5} />
              I&apos;ve boarded the Metro
            </Button>
          </div>
        )}

        {(journey.status === 'metro_in_progress' ||
          journey.status === 'approaching_destination_station') && (
          <div className="mt-3 space-y-2.5">
            {journey.metro_tracking && (
              <div className="rounded-[10px] border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] p-3">
                <p className="font-medium text-[var(--nr-text)] tabular-nums">
                  Est. to {destSt.name}:{' '}
                  {journey.metro_tracking.manual_arrival_confirmed
                    ? 'Arrival confirmed manually'
                    : `~${journey.metro_tracking.distance_to_dest_station_km} km · ~${formatDuration(journey.metro_tracking.eta_to_dest_station_min)}`}
                </p>
                <p className="mt-1 text-xs text-[var(--nr-muted)]">
                  Browser GPS updates only while permission is granted and this tab stays open. No
                  live train tracking API is connected; tunnels may interrupt GPS.
                </p>
              </div>
            )}

            {gpsNotice && (
              <div className="flex items-start gap-2 rounded-[10px] border border-[#e5a93b]/25 bg-[#e5a93b]/[0.08] px-3 py-2 text-xs text-[var(--nr-warning-text)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>{gpsNotice}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" loading={locating} onClick={handleBrowserGps}>
                <Navigation className="h-3.5 w-3.5" strokeWidth={1.5} />
                Share GPS
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={busy === 'arrived'}
                onClick={() => void onConfirmArrived()}
              >
                <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} />
                Reached station
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Stage 3: Last-mile */}
      <div
        className={`rounded-xl border p-3.5 text-xs ${
          journey.status.startsWith('last_mile') ||
          journey.status === 'awaiting_last_mile_driver' ||
          journey.status === 'approaching_destination_station'
            ? 'border-[#4cc38a]/40 bg-[var(--nr-raised)]'
            : 'border-[var(--nr-border-subtle)] bg-[var(--nr-bg)]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-medium text-[var(--nr-text)]">
            <Car className="h-4 w-4 text-[var(--nr-secondary)]" strokeWidth={1.5} />
            3. Last-mile from {destSt.name}
          </span>
          <span className="capitalize text-[var(--nr-muted)]">
            {lm ? lm.status.replace('_', ' ') : 'Pending'}
          </span>
        </div>

        {lm?.driver && (
          <div className="mt-1.5 space-y-0.5 text-[var(--nr-secondary)]">
            <p>
              Driver: <span className="text-[var(--nr-text)]">{lm.driver.name}</span> ·{' '}
              {lm.driver.vehicle_model} ({lm.driver.vehicle_plate})
              {lm.driver.phone_masked && ` · ${lm.driver.phone_masked}`}
            </p>
            {(journey.status === 'last_mile_assigned' || journey.status === 'last_mile_in_progress') && (() => {
              const f = describeDriverLocation(lm.driver.current_location)
              return (
                <p className="text-[11px] text-[var(--nr-muted)]">
                  {f
                    ? `${f.sourceLabel}${f.isStale ? ' · Stale' : ''} · ${f.ageLabel}`
                    : 'Live driver GPS unavailable'}
                </p>
              )
            })()}
          </div>
        )}

        {(journey.status === 'metro_in_progress' ||
          journey.status === 'approaching_destination_station') &&
          !lm && (
            <div className="mt-3">
              <Button
                variant="success"
                size="sm"
                fullWidth
                loading={busy === 'last_mile'}
                onClick={() => void onRequestLastMile()}
              >
                Request last-mile driver at {destSt.name}
              </Button>
            </div>
          )}

        {journey.status === 'awaiting_last_mile_driver' && (
          <div className="mt-2.5 space-y-2">
            <StatusBanner variant="warning">
              No driver has accepted yet. We never confirm a last-mile ride without driver
              acceptance. You can retry now or book when exiting {destSt.name}.
            </StatusBanner>
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              loading={busy === 'last_mile'}
              onClick={() => void onRequestLastMile()}
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
              Retry driver allocation
            </Button>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between rounded-xl border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] px-3.5 py-3 text-xs">
        <span className="text-[var(--nr-muted)]">Est. combined total</span>
        <span className="font-mono text-sm font-medium text-[var(--nr-text)] tabular-nums">
          {formatCurrency(journey.plan.total_fare)} · ~{formatDuration(journey.plan.total_time_min)}
        </span>
      </div>

      {journey.status === 'cancelled' && (
        <div className="flex items-center gap-2 rounded-[10px] border border-[#e5484d]/25 bg-[#e5484d]/[0.08] px-3.5 py-2.5 text-xs text-[var(--nr-negative-text)]">
          <XCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span>Journey cancelled.</span>
        </div>
      )}

      {isTerminal ? (
        <Button fullWidth onClick={onPlanAnother}>
          {journey.status === 'completed' && (
            <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
          )}
          Plan another journey
        </Button>
      ) : (
        canCancel && (
          <Button
            variant="danger"
            size="sm"
            fullWidth
            loading={busy === 'cancel'}
            disabled={busy === 'cancel'}
            onClick={() => setConfirmCancelOpen(true)}
          >
            Cancel journey
          </Button>
        )
      )}

      <Modal
        open={confirmCancelOpen}
        onClose={() => setConfirmCancelOpen(false)}
        title="Cancel this Metro + Ride journey?"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--nr-secondary)]">
            This will cancel the journey and any linked ride legs that have not yet started.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setConfirmCancelOpen(false)}>
              Keep journey
            </Button>
            <Button
              variant="danger"
              loading={busy === 'cancel'}
              onClick={() => {
                setConfirmCancelOpen(false)
                void onCancel()
              }}
            >
              Confirm cancel
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
