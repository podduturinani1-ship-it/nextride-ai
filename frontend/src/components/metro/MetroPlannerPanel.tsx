import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Car, Clock, Info, TrainFront, Check, Sparkles } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { locationApi } from '../../services/locationApi'
import { metroApi } from '../../services/metroApi'
import type { LocationPoint, RideCategoryId } from '../../types'
import type { Journey, MetroPlanOption, MultimodalPlanResponse } from '../../types/metro'
import { formatCurrency, formatDistance, formatDuration } from '../../utils/format'
import { LocationInput } from '../booking/LocationInput'
import { Button } from '../common/Button'
import { StatusBanner } from '../common/Feedback'

interface MetroPlannerPanelProps {
  pickup: LocationPoint | null
  destination: LocationPoint | null
  onPickupChange: (loc: LocationPoint | null) => void
  onDestinationChange: (loc: LocationPoint | null) => void
  onPlanChange: (plan: MetroPlanOption | null) => void
  activeField: 'pickup' | 'destination'
  onActiveFieldChange: (field: 'pickup' | 'destination') => void
  onJourneyCreated: (journey: Journey) => void
  onSwitchToDirect: () => void
}

const ROAD_OPTIONS: Array<{ id: RideCategoryId; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'economy', label: 'Economy' },
  { id: 'bike', label: 'Bike' },
  { id: 'premium', label: 'Premium' },
]

export function MetroPlannerPanel({
  pickup,
  destination,
  onPickupChange,
  onDestinationChange,
  onPlanChange,
  activeField,
  onActiveFieldChange,
  onJourneyCreated,
  onSwitchToDirect,
}: MetroPlannerPanelProps) {
  const { user } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()

  const [roadCategory, setRoadCategory] = useState<RideCategoryId>('economy')
  const [locating, setLocating] = useState(false)
  const [planning, setPlanning] = useState(false)
  const [booking, setBooking] = useState(false)
  const [planResult, setPlanResult] = useState<MultimodalPlanResponse | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const clearPlan = () => {
    setPlanResult(null)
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
          // Use raw coords fallback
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

  const handleCompare = async (overrideCat?: RideCategoryId) => {
    const cat = overrideCat || roadCategory
    setErrorMsg(null)
    if (!pickup || !destination) {
      setErrorMsg('Select both a pickup location and a destination to compare routes.')
      return
    }
    setPlanning(true)
    try {
      const res = await metroApi.plan(pickup, destination, cat)
      setPlanResult(res)
      onPlanChange(res.metro_plan)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to plan metro-assisted journey.')
      onPlanChange(null)
    } finally {
      setPlanning(false)
    }
  }

  const handleStartJourney = async () => {
    if (!user) {
      showToast('Please log in as a passenger to book a Metro + Ride journey.', 'info')
      navigate('/login?role=passenger', { state: { from: '/ride?mode=metro' } })
      return
    }
    if (user.role !== 'passenger') {
      showToast('Switch to a passenger account to book a journey.', 'error')
      return
    }
    if (!pickup || !destination) return

    setBooking(true)
    setErrorMsg(null)
    try {
      const res = await metroApi.createJourney(pickup, destination, roadCategory)
      showToast(`Journey created! Code: ${res.journey.journey_code}`, 'success')
      onJourneyCreated(res.journey)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not start multimodal journey.'
      setErrorMsg(msg)
      showToast(msg, 'error')
    } finally {
      setBooking(false)
    }
  }

  const metroPlan = planResult?.metro_plan || null
  const cmp = planResult?.comparison || null

  return (
    <div className="flex flex-col rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5 shadow-sm">
      <div className="mb-4">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--nr-raised)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--nr-secondary)]">
          <TrainFront className="h-3 w-3" />
          Hyderabad Metro · Stage 2A
        </div>
        <h2 className="mt-2 text-xl font-bold tracking-tight text-[var(--nr-text)]">
          Compare Direct Ride vs Metro + Ride
        </h2>
        <p className="mt-0.5 text-xs text-[var(--nr-muted)]">
          First-mile ride → Hyderabad Metro → Last-mile ride (estimated fares & times).
        </p>
      </div>

      <div className="space-y-2.5">
        <LocationInput
          label="Pickup location"
          placeholder="e.g., Bachupally, Hyderabad"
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
          label="Destination"
          placeholder="e.g., Jubilee Bus Station, Secunderabad"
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

      {/* First/Last-mile vehicle category */}
      <div className="mt-3.5">
        <p className="mb-1.5 text-[11px] font-medium text-[var(--nr-muted)]">
          First- & last-mile vehicle type
        </p>
        <div className="grid grid-cols-4 gap-1.5">
          {ROAD_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setRoadCategory(opt.id)
                if (planResult) {
                  void handleCompare(opt.id)
                }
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

      {!planResult && (
        <Button size="lg" fullWidth loading={planning} className="mt-4" onClick={() => void handleCompare()}>
          Compare Metro + Ride
          <ArrowRight className="h-4 w-4" />
        </Button>
      )}

      {planResult && !planResult.metro_available && (
        <div className="animate-fade-up mt-4 space-y-3">
          <StatusBanner variant="warning">
            {planResult.unavailable_reason || 'Metro route is not available for these locations.'}
          </StatusBanner>
          <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--nr-text)]">Direct {planResult.direct.category_name}</span>
              <span className="font-bold text-[var(--nr-text)]">
                {formatCurrency(planResult.direct.estimated_fare)}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--nr-muted)]">
              {formatDistance(planResult.direct.distance_km)} · {formatDuration(planResult.direct.duration_min)}
            </p>
          </div>
          <Button variant="secondary" fullWidth onClick={onSwitchToDirect}>
            Switch to Direct Ride
          </Button>
        </div>
      )}

      {planResult && metroPlan && cmp && (
        <div className="animate-fade-up mt-4 space-y-3.5">
          {/* Side-by-side comparison cards */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--nr-secondary)]">
                  <Car className="h-3.5 w-3.5" />
                  Direct Ride
                </span>
                {cmp.cheaper_option === 'direct' && (
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800">
                    Cheaper
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xl font-bold text-[var(--nr-text)]">
                {formatCurrency(cmp.direct_fare)}
              </p>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--nr-muted)]">
                <Clock className="h-3 w-3" />
                ~{formatDuration(cmp.direct_time_min)}
              </p>
            </div>

            <div className="rounded-xl border-2 border-neutral-950 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--nr-text)] whitespace-nowrap">
                  <TrainFront className="h-3.5 w-3.5 shrink-0" />
                  Metro + Ride
                </span>
                {cmp.cheaper_option === 'metro' && (
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800 whitespace-nowrap">
                    Saves ₹{Math.abs(cmp.cost_difference_inr)}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xl font-bold text-[var(--nr-text)]">
                {formatCurrency(cmp.metro_fare)}
              </p>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--nr-secondary)]">
                <Clock className="h-3 w-3" />
                ~{formatDuration(cmp.metro_time_min)}
              </p>
            </div>
          </div>

          <p className="rounded-lg bg-[var(--nr-bg)] px-3 py-2 text-xs font-medium text-[var(--nr-text)]">
            {cmp.summary}
          </p>

          {/* 3-segment breakdown */}
          <div className="space-y-2 rounded-xl border border-[var(--nr-border)] p-3.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-[var(--nr-text)]">
                  1. First-mile ({metroPlan.category_name})
                </p>
                <p className="text-[var(--nr-muted)]">
                  To {metroPlan.origin_station.name} · {formatDistance(metroPlan.first_mile.distance_km)} · ~{formatDuration(metroPlan.first_mile.duration_min)}
                </p>
              </div>
              <span className="font-semibold text-[var(--nr-text)]">
                {formatCurrency(metroPlan.first_mile.estimated_fare)}
              </span>
            </div>

            <div className="border-t border-neutral-100 pt-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-[var(--nr-text)]">
                    2. Hyderabad Metro ({metroPlan.metro.stops_count} stops)
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {metroPlan.metro.segments.map((seg, i) => (
                      <span
                        key={`${seg.line_id}-${i}`}
                        className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: seg.color }}
                      >
                        {seg.line_name}
                      </span>
                    ))}
                    {metroPlan.metro.interchange_count > 0 && (
                      <span className="text-[10px] text-[var(--nr-muted)]">
                        · Change at {metroPlan.metro.interchanges.map((s) => s.name).join(', ')}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[var(--nr-muted)]">
                    {metroPlan.origin_station.name} → {metroPlan.destination_station.name} · ~{formatDuration(metroPlan.metro.total_metro_time_min)} (incl. {metroPlan.metro.estimated_wait_min} min wait)
                  </p>
                </div>
                <span className="font-semibold text-[var(--nr-text)]">
                  {formatCurrency(metroPlan.metro.fare_inr)}
                </span>
              </div>
            </div>

            <div className="flex items-start justify-between gap-2 border-t border-neutral-100 pt-2">
              <div>
                <p className="font-semibold text-[var(--nr-text)]">
                  3. Last-mile ({metroPlan.category_name})
                </p>
                <p className="text-[var(--nr-muted)]">
                  From {metroPlan.destination_station.name} · {formatDistance(metroPlan.last_mile.distance_km)} · ~{formatDuration(metroPlan.last_mile.duration_min)}
                </p>
              </div>
              <span className="font-semibold text-[var(--nr-text)]">
                {formatCurrency(metroPlan.last_mile.estimated_fare)}
              </span>
            </div>
          </div>

          <StatusBanner variant="info">
            <span className="inline-flex items-start gap-1">
              <Sparkles className="mt-0.5 h-3 w-3 shrink-0" />
              <span>
                {cmp.disclaimer} Station coordinates are approximate corridor positions (not surveyed GPS), fares follow prototype distance slabs (INR 11–69), and the metro line is schematic (not rail-track geometry). {planResult.metro_metadata.attribution}
              </span>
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
              onClick={handleStartJourney}
            >
              <Check className="h-4 w-4 shrink-0" />
              {user ? 'Book Metro + Ride' : 'Sign in & book'}
            </Button>
          </div>

          {planResult.alternatives.length > 0 && (
            <details className="text-[11px] text-[var(--nr-muted)]">
              <summary className="flex cursor-pointer items-center gap-1 font-medium text-[var(--nr-secondary)]">
                <Info className="h-3 w-3" />
                {planResult.alternatives.length} alternative station pair(s) evaluated
              </summary>
              <div className="mt-1.5 space-y-1 pl-4">
                {planResult.alternatives.map((alt, idx) => (
                  <p key={idx}>
                    {alt.origin_station} → {alt.destination_station}: {formatCurrency(alt.total_fare)} · ~{formatDuration(alt.total_time_min)} ({alt.stops_count} stops, {alt.interchanges} change)
                  </p>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  )
}
