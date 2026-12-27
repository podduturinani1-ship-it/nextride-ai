import { useState } from 'react'
import { AlertTriangle, Car, CheckCircle2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react'
import type { TwoStageJourney } from '../../types/twoStage'
import { describeDriverLocation, formatCurrency, formatDuration } from '../../utils/format'
import { Badge } from '../common/Badge'
import { Button } from '../common/Button'
import { Modal } from '../common/Feedback'

interface ActiveTwoStageTrackerProps {
  journey: TwoStageJourney
  onRetrySecondStage: () => Promise<void>
  onMarkAtIntermediate: () => Promise<void>
  onCancel: () => Promise<void>
  onPlanAnother: () => void
  busy: string | null
}

const TS_LABELS: Record<string, string> = {
  planning: 'Planning',
  awaiting_first_stage_driver: 'Awaiting Leg 1 acceptance',
  awaiting_second_stage_driver: 'Awaiting Leg 2 acceptance',
  both_drivers_confirmed: 'Both drivers confirmed',
  first_stage_approaching: 'Leg 1 approaching',
  first_stage_in_progress: 'Leg 1 in progress',
  first_stage_completed: 'Arrived at transfer hub',
  at_intermediate_point: 'Waiting at transfer hub',
  second_stage_ready: 'Leg 2 driver ready',
  second_stage_in_progress: 'Leg 2 in progress',
  completed: 'Completed',
  safe_fallback_required: 'Safety alert: Leg 2 needed',
  allocation_failed: 'Allocation failed',
  cancelled: 'Cancelled',
}

export function ActiveTwoStageTracker({
  journey,
  onRetrySecondStage,
  onMarkAtIntermediate,
  onCancel,
  onPlanAnother,
  busy,
}: ActiveTwoStageTrackerProps) {
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false)
  const s1 = journey.stage_1_booking
  const s2 = journey.stage_2_booking
  const hub = journey.plan.intermediate_point
  const isTerminal =
    journey.status === 'completed' ||
    journey.status === 'cancelled' ||
    journey.status === 'allocation_failed'
  const canCancel = !isTerminal && journey.status !== 'second_stage_in_progress'

  return (
    <div className="animate-fade-up space-y-3.5 rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
            Journey {journey.journey_code}
          </p>
          <h2 className="mt-1 text-lg font-medium text-[var(--nr-text)]">
            {TS_LABELS[journey.status] || journey.status}
          </h2>
        </div>
        <Badge
          variant={
            journey.status === 'completed'
              ? 'success'
              : journey.status === 'safe_fallback_required' || journey.status === 'cancelled'
                ? 'danger'
                : journey.is_confirmed
                  ? 'success'
                  : 'warning'
          }
        >
          {journey.is_confirmed ? 'Confirmed' : 'Pending'}
        </Badge>
      </div>

      {journey.safety_warning && (
        <div
          className={`flex items-start gap-2 rounded-[10px] border px-3.5 py-2.5 text-xs ${
            journey.status === 'safe_fallback_required'
              ? 'border-[#e5484d]/30 bg-[#e5484d]/[0.08] text-[var(--nr-negative-text)]'
              : 'border-[#e5a93b]/25 bg-[#e5a93b]/[0.08] text-[var(--nr-warning-text)]'
          }`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span>{journey.safety_warning}</span>
        </div>
      )}

      {journey.is_confirmed && !isTerminal && (
        <div className="flex items-center gap-2 rounded-[10px] border border-[#4cc38a]/25 bg-[#4cc38a]/[0.08] px-3.5 py-2.5 text-xs text-[var(--nr-positive-text)]">
          <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span>Both Stage 1 and Stage 2 drivers have explicitly accepted your journey.</span>
        </div>
      )}

      {/* Stage 1 */}
      <div className="rounded-xl border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] p-3.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-medium text-[var(--nr-text)]">
            <span className="h-2 w-2 rounded-full bg-[#60a5fa]" />
            Stage 1: Pickup → {hub.name}
          </span>
          <span className="capitalize text-[var(--nr-muted)]">
            {s1 ? s1.status.replace('_', ' ') : '—'}
          </span>
        </div>
        {s1?.driver ? (
          <div className="mt-1.5 space-y-0.5 text-[var(--nr-secondary)]">
            <p>
              Driver: <span className="text-[var(--nr-text)]">{s1.driver.name}</span> ·{' '}
              {s1.driver.vehicle_model} ({s1.driver.vehicle_plate})
              {s1.driver.phone_masked && ` · ${s1.driver.phone_masked}`}
            </p>
            {!isTerminal && s1.driver.current_location && (() => {
              const f = describeDriverLocation(s1.driver.current_location)
              return f ? (
                <p className="text-[11px] text-[var(--nr-muted)]">
                  {f.sourceLabel}{f.isStale ? ' · Stale' : ''} · {f.ageLabel}
                </p>
              ) : null
            })()}
          </div>
        ) : (
          <p className="mt-1.5 text-[var(--nr-muted)]">No driver assigned yet</p>
        )}
        <p className="mt-1 text-xs text-[var(--nr-muted)]">
          Transfer point only — NOT your final destination
        </p>
      </div>

      {/* Stage 2 (quiet Graphite surface + violet dot indicator) */}
      <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-medium text-[var(--nr-text)]">
            <span className="h-2 w-2 rounded-full bg-[#a78bfa]" />
            <Car className="h-3.5 w-3.5 text-[var(--nr-muted)]" strokeWidth={1.5} />
            Stage 2: {hub.name} → Final destination
          </span>
          <span className="capitalize text-[var(--nr-muted)]">
            {s2 ? s2.status.replace('_', ' ') : '—'}
          </span>
        </div>
        {s2?.driver ? (
          <div className="mt-1.5 space-y-0.5 text-[var(--nr-secondary)]">
            <p>
              Driver: <span className="text-[var(--nr-text)]">{s2.driver.name}</span> ·{' '}
              {s2.driver.vehicle_model} ({s2.driver.vehicle_plate})
              {s2.driver.phone_masked && ` · ${s2.driver.phone_masked}`}
            </p>
            {!isTerminal && s2.driver.current_location && (() => {
              const f = describeDriverLocation(s2.driver.current_location)
              return f ? (
                <p className="text-[11px] text-[var(--nr-muted)]">
                  {f.sourceLabel}{f.isStale ? ' · Stale' : ''} · {f.ageLabel}
                </p>
              ) : null
            })()}
          </div>
        ) : (
          <p className="mt-1.5 font-medium text-[var(--nr-negative-text)]">
            No confirmed second-stage driver right now
          </p>
        )}

        {(journey.status === 'safe_fallback_required' ||
          (journey.status === 'awaiting_second_stage_driver' &&
            (!s2 || s2.status === 'requested'))) && (
          <div className="mt-3">
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              loading={busy === 'retry_s2'}
              onClick={() => void onRetrySecondStage()}
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
              Retry Stage 2 driver allocation
            </Button>
          </div>
        )}
      </div>

      {journey.status === 'first_stage_completed' && (
        <Button
          size="sm"
          fullWidth
          loading={busy === 'at_hub'}
          onClick={() => void onMarkAtIntermediate()}
        >
          I&apos;m waiting at {hub.name}
        </Button>
      )}

      <div className="flex items-center justify-between rounded-xl border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] px-3.5 py-3 text-xs">
        <span className="text-[var(--nr-muted)]">Est. combined total</span>
        <span className="font-mono text-sm font-medium text-[var(--nr-text)] tabular-nums">
          {formatCurrency(journey.plan.combined_fare)} · ~
          {formatDuration(journey.plan.combined_time_min)}
        </span>
      </div>

      {journey.status === 'cancelled' && (
        <div className="flex items-center gap-2 rounded-[10px] border border-[#e5484d]/25 bg-[#e5484d]/[0.08] px-3.5 py-2.5 text-xs text-[var(--nr-negative-text)]">
          <XCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span>Two-Stage journey cancelled</span>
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
        title="Cancel this Two-Stage journey?"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--nr-secondary)]">
            This will cancel the journey and any linked legs that have not yet started.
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
