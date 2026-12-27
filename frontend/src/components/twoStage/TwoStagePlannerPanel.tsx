import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Car,
  Check,
  Clock,
  ShieldCheck,
  Sparkles,
  Split,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { locationApi } from '../../services/locationApi'
import { twoStageApi } from '../../services/twoStageApi'
import type { LocationPoint, RideCategoryId } from '../../types'
import type {
  TwoStageJourney,
  TwoStagePlanOption,
  TwoStagePlanResponse,
} from '../../types/twoStage'
import { formatCurrency, formatDistance, formatDuration } from '../../utils/format'
import { LocationInput } from '../booking/LocationInput'
import { Button } from '../common/Button'
import { StatusBanner } from '../common/Feedback'

interface TwoStagePlannerPanelProps {
  pickup: LocationPoint | null
  destination: LocationPoint | null
  onPickupChange: (loc: LocationPoint | null) => void
  onDestinationChange: (loc: LocationPoint | null) => void
  onPlanChange: (plan: TwoStagePlanOption | null) => void
  activeField: 'pickup' | 'destination'
  onActiveFieldChange: (field: 'pickup' | 'destination') => void
  onJourneyCreated: (journey: TwoStageJourney) => void
  onSwitchToDirect: () => void
}

const ROAD_OPTIONS: Array<{ id: RideCategoryId; label: string }> = [
  { id: 'economy', label: 'Economy' },
  { id: 'auto', label: 'Auto' },
  { id: 'bike', label: 'Bike' },
  { id: 'premium', label: 'Premium' },
]

export function TwoStagePlannerPanel({
  pickup,
  destination,
  onPickupChange,
  onDestinationChange,
  onPlanChange,
  activeField,
  onActiveFieldChange,
  onJourneyCreated,
  onSwitchToDirect,
}: TwoStagePlannerPanelProps) {
  const { user } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()

  const [roadCategory, setRoadCategory] = useState<RideCategoryId>('economy')
  const [locating, setLocating] = useState(false)
  const [planning, setPlanning] = useState(false)
  const [booking, setBooking] = useState(false)
  const [result, setResult] = useState<TwoStagePlanResponse | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const clearPlan = () => {
    setResult(null)
    onPlanChange(null)
    setErrorMsg(null)
  }

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      showToast('Geolocation is not supported by your browser.', 'error')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords
        let address = `Current location (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`
        try {
          const res = await locationApi.reverse(latitude, longitude)
          address = res.result.short_name || res.result.display_name
        } catch {
          // Raw coords fallback
        }
        onPickupChange({ address, lat: latitude, lng: longitude })
        clearPlan()
        setLocating(false)
      },
      () => {
        setLocating(false)
        showToast('Location permission denied. Search or click on the map.', 'error')
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  const handleCheck = async (overrideCat?: RideCategoryId) => {
    const cat = overrideCat || roadCategory
    setErrorMsg(null)
    if (!pickup || !destination) {
      setErrorMsg('Select both a pickup location and a final destination.')
      return
    }
    setPlanning(true)
    try {
      const res = await twoStageApi.plan(pickup, destination, cat)
      setResult(res)
      onPlanChange(res.two_stage_plan)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to evaluate Two-Stage Ride.')
      onPlanChange(null)
    } finally {
      setPlanning(false)
    }
  }

  const handleBook = async () => {
    if (!user) {
      showToast('Please log in as a passenger to request a Two-Stage Ride.', 'info')
      navigate('/login?role=passenger', { state: { from: '/ride?mode=two_stage' } })
      return
    }
    if (user.role !== 'passenger') {
      showToast('Switch to a passenger account to book a Two-Stage Ride.', 'error')
      return
    }
    if (!pickup || !destination) return

    setBooking(true)
    setErrorMsg(null)
    try {
      const res = await twoStageApi.createJourney(pickup, destination, roadCategory)
      showToast(
        `Requests sent (${res.journey.journey_code}). NOT confirmed until both drivers accept.`,
        'info'
      )
      onJourneyCreated(res.journey)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create Two-Stage journey.'
      setErrorMsg(msg)
      showToast(msg, 'error')
    } finally {
      setBooking(false)
    }
  }

  const plan = result?.two_stage_plan || null
  const cmp = result?.comparison || null

  return (
    <div className="flex flex-col rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5 shadow-sm">
      <div className="mb-4">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
          <Split className="h-3 w-3" />
          Remote Destinations · Stage 2B
        </div>
        <h2 className="mt-2 text-xl font-bold tracking-tight text-[var(--nr-text)]">
          Two-Stage Ride Allocation
        </h2>
        <p className="mt-0.5 text-xs text-[var(--nr-muted)]">
          Splits remote trips at a safe high-activity transfer hub. Both drivers must accept before confirmation.
        </p>
      </div>

      <div className="space-y-2.5">
        <LocationInput
          label="Pickup location"
          placeholder="e.g., Miyapur, Hyderabad"
          value={pickup}
          onChange={(loc) => {
            onPickupChange(loc)
            clearPlan()
          }}
          markerVariant="pickup"
          showCurrentLocation
          onUseCurrentLocation={handleUseCurrentLocation}
          locating={locating}
          onFocusField={() => onActiveFieldChange('pickup')}
          isActive={activeField === 'pickup'}
        />
        <LocationInput
          label="Final destination"
          placeholder="e.g., Isnapur, Telangana"
          value={destination}
          onChange={(loc) => {
            onDestinationChange(loc)
            clearPlan()
          }}
          markerVariant="destination"
          onFocusField={() => onActiveFieldChange('destination')}
          isActive={activeField === 'destination'}
        />
      </div>

      <div className="mt-3.5">
        <p className="mb-1.5 text-[11px] font-medium text-[var(--nr-muted)]">Vehicle category</p>
        <div className="grid grid-cols-4 gap-1.5">
          {ROAD_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setRoadCategory(opt.id)
                if (result) void handleCheck(opt.id)
              }}
              className={`rounded-lg border py-1.5 text-xs font-medium transition ${
                roadCategory === opt.id
                  ? 'border-[var(--nr-accent)] bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]'
                  : 'border-[var(--nr-border)] bg-[var(--nr-bg)] text-[var(--nr-secondary)] hover:border-[var(--nr-border-strong)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <StatusBanner variant="warning" className="mt-3.5">
          {errorMsg}
        </StatusBanner>
      )}

      {!result && (
        <Button size="lg" fullWidth loading={planning} className="mt-4" onClick={() => void handleCheck()}>
          Check Two-Stage availability
          <ArrowRight className="h-4 w-4" />
        </Button>
      )}

      {result && !result.two_stage_available && (
        <div className="animate-fade-up mt-4 space-y-3">
          <StatusBanner variant="warning">
            <strong>Two-Stage unavailable:</strong> {result.unavailable_reason}
          </StatusBanner>
          <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--nr-text)]">Direct {result.direct.category_name}</span>
              <span className="font-bold text-[var(--nr-text)]">
                {formatCurrency(result.direct.estimated_fare)}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--nr-muted)]">
              {formatDistance(result.direct.distance_km)} · ~{formatDuration(result.direct.duration_min)}
            </p>
          </div>
          <Button variant="secondary" fullWidth onClick={onSwitchToDirect}>
            Switch to Direct Ride
          </Button>
        </div>
      )}

      {result && plan && cmp && (
        <div className="animate-fade-up mt-4 space-y-3.5">
          {/* Comparison cards */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--nr-secondary)]">
                <Car className="h-3.5 w-3.5" />
                Direct Ride
              </span>
              <p className="mt-1.5 text-xl font-bold text-[var(--nr-text)]">
                {formatCurrency(cmp.direct_fare)}
              </p>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--nr-muted)]">
                <Clock className="h-3 w-3" />
                ~{formatDuration(cmp.direct_time_min)}
              </p>
            </div>
            <div className="rounded-xl border-2 border-indigo-600 bg-white p-3">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-800">
                <Split className="h-3.5 w-3.5" />
                Two-Stage
              </span>
              <p className="mt-1.5 text-xl font-bold text-[var(--nr-text)]">
                {formatCurrency(cmp.two_stage_fare)}
              </p>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--nr-secondary)]">
                <Clock className="h-3 w-3" />
                ~{formatDuration(cmp.two_stage_time_min)}
              </p>
            </div>
          </div>

          {/* Transfer hub explanation */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-950">
            <p className="font-semibold">
              Transfer Point (NOT final stop): {plan.intermediate_point.name}
            </p>
            <p className="mt-0.5 text-[11px] text-amber-900">
              {plan.intermediate_point.safety_note} · Prototype demand score:{' '}
              <strong>{(plan.intermediate_point.simulated_demand_score * 100).toFixed(0)}/100</strong>{' '}
              (simulated, not live demand)
            </p>
          </div>

          {/* Two-leg breakdown */}
          <div className="space-y-2 rounded-xl border border-[var(--nr-border)] p-3.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-[var(--nr-text)]">
                  1. Stage 1: Pickup → {plan.intermediate_point.name}
                </p>
                <p className="text-[var(--nr-muted)]">
                  {formatDistance(plan.stage_1.distance_km)} · ~{formatDuration(plan.stage_1.duration_min)} ·{' '}
                  <span className="text-emerald-700">
                    {plan.stage_1.live_available_drivers} online driver(s)
                  </span>
                </p>
              </div>
              <span className="font-semibold text-[var(--nr-text)]">
                {formatCurrency(plan.stage_1.estimated_fare)}
              </span>
            </div>

            <div className="border-t border-neutral-100 pt-1.5 text-[11px] text-[var(--nr-muted)]">
              Est. transfer wait: ~{plan.transfer_wait_min} min at hub
            </div>

            <div className="flex items-start justify-between gap-2 border-t border-neutral-100 pt-2">
              <div>
                <p className="font-semibold text-indigo-900">
                  2. Stage 2: {plan.intermediate_point.name} → Final Destination
                </p>
                <p className="text-[var(--nr-muted)]">
                  {formatDistance(plan.stage_2.distance_km)} · ~{formatDuration(plan.stage_2.duration_min)} ·{' '}
                  <span className="text-emerald-700">
                    {plan.stage_2.live_available_drivers} distinct online driver(s)
                  </span>
                </p>
              </div>
              <span className="font-semibold text-[var(--nr-text)]">
                {formatCurrency(plan.stage_2.estimated_fare)}
              </span>
            </div>
          </div>

          <StatusBanner variant="info">
            <span className="inline-flex items-start gap-1">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
              <span>
                <strong>Safety guarantee:</strong> Split journey is NOT confirmed until BOTH drivers explicitly accept. {cmp.disclaimer}
              </span>
            </span>
          </StatusBanner>

          <StatusBanner variant="info">
            <span className="inline-flex items-start gap-1">
              <Sparkles className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{cmp.summary}</span>
            </span>
          </StatusBanner>

          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="md"
              className="shrink-0 whitespace-nowrap"
              onClick={onSwitchToDirect}
            >
              Direct Ride
            </Button>
            <Button
              size="md"
              fullWidth
              loading={booking}
              disabled={planning}
              onClick={handleBook}
            >
              <Check className="h-4 w-4 shrink-0" />
              {user ? 'Request both drivers' : 'Sign in & request'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
