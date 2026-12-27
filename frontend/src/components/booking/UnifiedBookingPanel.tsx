import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  Briefcase,
  Car,
  CarFront,
  Check,
  Clock,
  Crown,
  Home,
  Loader2,
  MapPin,
  ShieldCheck,
  Split,
  Star,
  TrainFront,
  Users,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { locationApi } from '../../services/locationApi'
import { metroApi } from '../../services/metroApi'
import { passengerApi, rideApi } from '../../services/rideApi'
import { twoStageApi } from '../../services/twoStageApi'
import type {
  Booking,
  FareEstimateResponse,
  LocationPoint,
  PassengerUser,
  RideCategoryId,
  RouteInfo,
} from '../../types'
import type { Journey, MetroPlanOption, MultimodalPlanResponse } from '../../types/metro'
import type {
  TwoStageJourney,
  TwoStagePlanOption,
  TwoStagePlanResponse,
} from '../../types/twoStage'
import { formatCurrency, formatDistance, formatDuration } from '../../utils/format'
import { savePendingBooking, type UnifiedJourneyMode } from '../../utils/pendingBooking'
import {
  SERVICE_AREA_MESSAGE,
  getRecentDestinations,
  haversineKm,
  isInHyderabadServiceArea,
  saveRecentDestination,
} from '../../utils/serviceArea'
import { Button } from '../common/Button'
import { StatusBanner } from '../common/Feedback'
import { LocationInput } from './LocationInput'

interface UnifiedBookingPanelProps {
  pickup: LocationPoint | null
  destination: LocationPoint | null
  onPickupChange: (loc: LocationPoint | null) => void
  onDestinationChange: (loc: LocationPoint | null) => void
  onCurrentGpsChange?: (gps: { lat: number; lng: number; accuracy?: number } | null) => void
  onPreviewRouteChange: (payload: {
    route: RouteInfo | null
    metroPlan: MetroPlanOption | null
    twoStagePlan: TwoStagePlanOption | null
  }) => void
  activeField: 'pickup' | 'destination'
  onActiveFieldChange: (field: 'pickup' | 'destination') => void
  onOpenMapPicker: (target: 'pickup' | 'destination') => void
  onDirectBooked: (booking: Booking) => void
  onMetroBooked: (journey: Journey) => void
  onTwoStageBooked: (journey: TwoStageJourney) => void
  initialJourneyMode?: UnifiedJourneyMode
  initialCategory?: RideCategoryId
  autoLoadOptions?: boolean
}

type BookingStep = 'locations' | 'options' | 'vehicles'

function VehicleIcon({ id, className }: { id: RideCategoryId; className?: string }) {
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

export function UnifiedBookingPanel({
  pickup,
  destination,
  onPickupChange,
  onDestinationChange,
  onCurrentGpsChange,
  onPreviewRouteChange,
  activeField,
  onActiveFieldChange,
  onOpenMapPicker,
  onDirectBooked,
  onMetroBooked,
  onTwoStageBooked,
  initialJourneyMode = 'direct',
  initialCategory = 'economy',
  autoLoadOptions = false,
}: UnifiedBookingPanelProps) {
  const { user, updateLocalUser } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()

  const [step, setStep] = useState<BookingStep>('locations')
  const [selectedMode, setSelectedMode] = useState<UnifiedJourneyMode>(initialJourneyMode)
  const [selectedCategory, setSelectedCategory] = useState<RideCategoryId>(initialCategory)

  const [locating, setLocating] = useState(false)
  const [gpsHint, setGpsHint] = useState<string | null>(null)
  const [loadingOptions, setLoadingOptions] = useState(false)
  const [updatingModeFare, setUpdatingModeFare] = useState(false)
  const [bookingLoading, setBookingLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [directRes, setDirectRes] = useState<FareEstimateResponse | null>(null)
  const [metroRes, setMetroRes] = useState<MultimodalPlanResponse | null>(null)
  const [twoStageRes, setTwoStageRes] = useState<TwoStagePlanResponse | null>(null)
  const [recentPlaces, setRecentPlaces] = useState<LocationPoint[]>(() => getRecentDestinations())
  const [savingPlaceAddr, setSavingPlaceAddr] = useState<string | null>(null)

  const autoGpsAttemptedRef = useRef(false)
  const autoOptionsDoneRef = useRef(false)

  const passenger = user?.role === 'passenger' ? (user as PassengerUser) : null
  const savedLocations = passenger?.saved_locations || []

  useEffect(() => {
    if (!passenger) return
    passengerApi
      .rides()
      .then((res) => {
        const fromHistory: LocationPoint[] = []
        for (const r of res.rides) {
          if (
            isInHyderabadServiceArea(r.destination.lat, r.destination.lng) &&
            !fromHistory.some(
              (d) => d.address.toLowerCase() === r.destination.address.toLowerCase()
            )
          ) {
            fromHistory.push(r.destination)
          }
          if (fromHistory.length >= 5) break
        }
        if (fromHistory.length > 0) {
          setRecentPlaces((prev) => {
            const merged = [...fromHistory]
            for (const p of prev) {
              if (!merged.some((m) => m.address.toLowerCase() === p.address.toLowerCase())) {
                merged.push(p)
              }
            }
            return merged.slice(0, 5)
          })
        }
      })
      .catch(() => {})
  }, [passenger])

  const pushMapPreview = useCallback(
    (
      mode: UnifiedJourneyMode,
      d: FareEstimateResponse | null,
      m: MultimodalPlanResponse | null,
      t: TwoStagePlanResponse | null
    ) => {
      if (mode === 'metro' && m?.metro_plan) {
        onPreviewRouteChange({ route: null, metroPlan: m.metro_plan, twoStagePlan: null })
      } else if (mode === 'two_stage' && t?.two_stage_plan) {
        onPreviewRouteChange({ route: null, metroPlan: null, twoStagePlan: t.two_stage_plan })
      } else if (d?.route) {
        onPreviewRouteChange({ route: d.route, metroPlan: null, twoStagePlan: null })
      } else {
        onPreviewRouteChange({ route: null, metroPlan: null, twoStagePlan: null })
      }
    },
    [onPreviewRouteChange]
  )

  const clearCalculatedOptions = useCallback(() => {
    setDirectRes(null)
    setMetroRes(null)
    setTwoStageRes(null)
    setStep('locations')
    setErrorMsg(null)
    onPreviewRouteChange({ route: null, metroPlan: null, twoStagePlan: null })
  }, [onPreviewRouteChange])

  const detectCurrentLocation = useCallback(
    (silent = false) => {
      if (!navigator.geolocation) {
        if (!silent) {
          setGpsHint('Location access is not available. Enter a pickup address in Hyderabad')
        }
        return
      }
      setLocating(true)
      setGpsHint(null)
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude, longitude, accuracy } = pos.coords
          if (typeof accuracy === 'number' && accuracy > 25000) {
            setLocating(false)
            setGpsHint('Could not pinpoint a street address. Enter pickup in Hyderabad')
            return
          }
          if (!isInHyderabadServiceArea(latitude, longitude)) {
            setLocating(false)
            setGpsHint(SERVICE_AREA_MESSAGE)
            if (!silent) showToast('Current GPS location is outside Hyderabad service area', 'info')
            return
          }
          onCurrentGpsChange?.({ lat: latitude, lng: longitude, accuracy })
          try {
            const rev = await locationApi.reverse(latitude, longitude)
            if (rev.result.in_service_area === false) {
              setGpsHint(SERVICE_AREA_MESSAGE)
              return
            }
            const readable = rev.result.short_name || rev.result.display_name
            if (!readable) {
              setGpsHint('Could not find a street name. Enter pickup manually')
              return
            }
            onPickupChange({ address: readable, lat: latitude, lng: longitude })
            onActiveFieldChange('destination')
            setGpsHint(null)
          } catch {
            setGpsHint('Could not look up your street address. Enter pickup manually')
          } finally {
            setLocating(false)
          }
        },
        () => {
          setLocating(false)
          if (!silent) {
            setGpsHint('Location permission denied. Enter pickup in Hyderabad')
          }
        },
        { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 }
      )
    },
    [onPickupChange, onActiveFieldChange, onCurrentGpsChange, showToast]
  )

  useEffect(() => {
    if (autoGpsAttemptedRef.current || pickup) return
    autoGpsAttemptedRef.current = true
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((res) => {
          if (res.state === 'granted') detectCurrentLocation(true)
        })
        .catch(() => {})
    }
  }, [pickup, detectCurrentLocation])

  const loadAllJourneyOptions = useCallback(
    async (p: LocationPoint, d: LocationPoint, cat: RideCategoryId = selectedCategory) => {
      setErrorMsg(null)
      if (!isInHyderabadServiceArea(p.lat, p.lng) || !isInHyderabadServiceArea(d.lat, d.lng)) {
        setErrorMsg(SERVICE_AREA_MESSAGE)
        onPreviewRouteChange({ route: null, metroPlan: null, twoStagePlan: null })
        return
      }

      setLoadingOptions(true)
      try {
        const directData = await rideApi.estimate(p, d)
        const [metroSettled, tsSettled] = await Promise.allSettled([
          metroApi.plan(p, d, cat),
          twoStageApi.plan(p, d, cat),
        ])

        const mData = metroSettled.status === 'fulfilled' ? metroSettled.value : null
        const tData = tsSettled.status === 'fulfilled' ? tsSettled.value : null

        setDirectRes(directData)
        setMetroRes(mData)
        setTwoStageRes(tData)

        let nextMode: UnifiedJourneyMode = 'direct'
        if (initialJourneyMode === 'metro' && mData?.metro_available) nextMode = 'metro'
        if (initialJourneyMode === 'two_stage' && tData?.two_stage_available) nextMode = 'two_stage'

        setSelectedMode(nextMode)
        saveRecentDestination(d)
        setRecentPlaces(getRecentDestinations())
        setStep('options')
        pushMapPreview(nextMode, directData, mData, tData)
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch ride options')
        onPreviewRouteChange({ route: null, metroPlan: null, twoStagePlan: null })
      } finally {
        setLoadingOptions(false)
      }
    },
    [selectedCategory, initialJourneyMode, onPreviewRouteChange, pushMapPreview]
  )

  useEffect(() => {
    if (autoLoadOptions && !autoOptionsDoneRef.current && pickup && destination) {
      autoOptionsDoneRef.current = true
      void loadAllJourneyOptions(pickup, destination, selectedCategory)
    }
  }, [autoLoadOptions, pickup, destination, selectedCategory, loadAllJourneyOptions])

  const handleSeeOptions = () => {
    if (!pickup) {
      setErrorMsg('Select a pickup location in Hyderabad')
      return
    }
    if (!destination) {
      setErrorMsg('Select a destination in Hyderabad')
      return
    }
    void loadAllJourneyOptions(pickup, destination, selectedCategory)
  }

  const handleSelectJourneyMode = (mode: UnifiedJourneyMode) => {
    setSelectedMode(mode)
    setErrorMsg(null)
    pushMapPreview(mode, directRes, metroRes, twoStageRes)
    setStep('vehicles')
  }

  const handleSelectVehicle = async (cat: RideCategoryId) => {
    setSelectedCategory(cat)
    if (!pickup || !destination) return

    if (selectedMode === 'metro') {
      setUpdatingModeFare(true)
      try {
        const updated = await metroApi.plan(pickup, destination, cat)
        setMetroRes(updated)
        pushMapPreview('metro', directRes, updated, twoStageRes)
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to refresh metro fare')
      } finally {
        setUpdatingModeFare(false)
      }
    } else if (selectedMode === 'two_stage') {
      setUpdatingModeFare(true)
      try {
        const updated = await twoStageApi.plan(pickup, destination, cat)
        setTwoStageRes(updated)
        pushMapPreview('two_stage', directRes, metroRes, updated)
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to refresh two-stage fare')
      } finally {
        setUpdatingModeFare(false)
      }
    }
  }

  const handleSavePlaceStar = async (place: LocationPoint) => {
    if (!passenger) {
      showToast('Sign in to save favourite places', 'info')
      return
    }
    const alreadySaved = savedLocations.some(
      (s) => s.address.toLowerCase() === place.address.toLowerCase()
    )
    if (alreadySaved) {
      showToast('Already in saved places', 'info')
      return
    }
    setSavingPlaceAddr(place.address)
    try {
      const res = await passengerApi.addSavedLocation({
        label: place.address.split(',')[0].slice(0, 24),
        address: place.address,
        lat: place.lat,
        lng: place.lng,
      })
      updateLocalUser({ ...passenger, saved_locations: res.saved_locations })
      showToast('Saved to your places', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save place', 'error')
    } finally {
      setSavingPlaceAddr(null)
    }
  }

  const handleConfirmBooking = async () => {
    if (!pickup || !destination) return
    if (!user) {
      savePendingBooking({
        pickup,
        destination,
        category: selectedCategory,
        journeyMode: selectedMode,
      })
      showToast('Sign in to confirm your booking — route saved', 'info')
      navigate('/login?role=passenger', { state: { from: '/ride' } })
      return
    }
    if (user.role !== 'passenger') {
      showToast('Switch to a passenger account to book a ride', 'error')
      return
    }

    setBookingLoading(true)
    setErrorMsg(null)
    try {
      if (selectedMode === 'direct') {
        const res = await rideApi.create(pickup, destination, selectedCategory)
        showToast(`Ride booked: ${res.booking.booking_code}`, 'success')
        onDirectBooked(res.booking)
      } else if (selectedMode === 'metro') {
        const res = await metroApi.createJourney(pickup, destination, selectedCategory)
        showToast(`Metro + Ride booked: ${res.journey.journey_code}`, 'success')
        onMetroBooked(res.journey)
      } else {
        const res = await twoStageApi.createJourney(pickup, destination, selectedCategory)
        showToast(
          `Requests sent (${res.journey.journey_code}) — waiting for both drivers`,
          'info'
        )
        onTwoStageBooked(res.journey)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not complete booking'
      setErrorMsg(msg)
      showToast(msg, 'error')
    } finally {
      setBookingLoading(false)
    }
  }

  const cheapestDirectFare = directRes
    ? Math.min(...directRes.categories.map((c) => c.estimated_fare))
    : null
  const activeDirectCat =
    directRes?.categories.find((c) => c.id === selectedCategory) || directRes?.categories[0]

  const homeSaved = savedLocations.find((s) => s.label.toLowerCase() === 'home')
  const workSaved = savedLocations.find((s) => s.label.toLowerCase() === 'work')

  return (
    <div className="flex flex-col rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5 sm:p-6">
      {/* Header */}
      <div className="mb-5 flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            if (step === 'vehicles') {
              setStep('options')
              pushMapPreview(selectedMode, directRes, metroRes, twoStageRes)
            } else if (step === 'options') {
              setStep('locations')
            } else {
              navigate('/')
            }
          }}
          aria-label={step === 'locations' ? 'Back to home' : 'Back'}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-hover)]"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-medium tracking-tight text-[var(--nr-text)] sm:text-2xl">
            {step === 'locations' && 'Plan your ride'}
            {step === 'options' && 'Choose how to travel'}
            {step === 'vehicles' &&
              (selectedMode === 'direct'
                ? 'Choose a ride'
                : selectedMode === 'metro'
                  ? 'First & last-mile vehicle'
                  : 'Vehicle for both legs')}
          </h1>
          {step !== 'locations' && (
            <p className="mt-0.5 text-xs text-[var(--nr-muted)]">
              {step === 'options'
                ? 'Compare available options for this route'
                : 'Fares and trip durations are estimates'}
            </p>
          )}
        </div>
      </div>

      {/* STEP 1: Connected Pickup / Destination Planner (Signature Route-Node Grammar) */}
      {step === 'locations' && (
        <div className="space-y-4">
          <div className="flex min-w-0 items-stretch rounded-xl border border-[var(--nr-border-focus)] bg-[var(--nr-bg)] px-3 py-1">
            <div className="flex flex-col items-center py-4 pr-2" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-[#4cc38a]" />
              <span className="my-1.5 w-px flex-1 bg-[var(--nr-border-strong)]" />
              <span className="h-2.5 w-2.5 rounded-xs bg-[#e5484d]" />
            </div>

            <div className="min-w-0 flex-1 divide-y divide-[var(--nr-border-subtle)]">
              <LocationInput
                variant="connected"
                label="Pickup location"
                placeholder="Enter pickup in Hyderabad"
                value={pickup}
                onChange={(loc) => {
                  onPickupChange(loc)
                  setGpsHint(null)
                  clearCalculatedOptions()
                }}
                onOutsideServiceArea={(msg) => setErrorMsg(msg)}
                markerVariant="pickup"
                showCurrentLocation
                onUseCurrentLocation={() => detectCurrentLocation(false)}
                locating={locating}
                onFocusField={() => onActiveFieldChange('pickup')}
                isActive={activeField === 'pickup'}
              />
              <LocationInput
                variant="connected"
                label="Destination"
                placeholder="Where to?"
                value={destination}
                onChange={(loc) => {
                  onDestinationChange(loc)
                  clearCalculatedOptions()
                }}
                onOutsideServiceArea={(msg) => setErrorMsg(msg)}
                markerVariant="destination"
                onFocusField={() => onActiveFieldChange('destination')}
                isActive={activeField === 'destination'}
              />
            </div>
          </div>

          {gpsHint && <StatusBanner variant="info">{gpsHint}</StatusBanner>}
          {errorMsg && <StatusBanner variant="warning">{errorMsg}</StatusBanner>}

          {/* Saved places shortcuts */}
          <div className="flex gap-2 overflow-x-auto pb-0.5 no-scrollbar">
            <button
              type="button"
              onClick={() => {
                if (homeSaved && isInHyderabadServiceArea(homeSaved.lat, homeSaved.lng)) {
                  onDestinationChange({
                    address: homeSaved.address,
                    lat: homeSaved.lat,
                    lng: homeSaved.lng,
                  })
                  clearCalculatedOptions()
                } else {
                  navigate(passenger ? '/account' : '/login')
                }
              }}
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] px-3 text-xs font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-hover)]"
            >
              <Home className="h-3.5 w-3.5 text-[var(--nr-muted)]" strokeWidth={1.5} />
              {homeSaved ? 'Home' : 'Add Home'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (workSaved && isInHyderabadServiceArea(workSaved.lat, workSaved.lng)) {
                  onDestinationChange({
                    address: workSaved.address,
                    lat: workSaved.lat,
                    lng: workSaved.lng,
                  })
                  clearCalculatedOptions()
                } else {
                  navigate(passenger ? '/account' : '/login')
                }
              }}
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] px-3 text-xs font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-hover)]"
            >
              <Briefcase className="h-3.5 w-3.5 text-[var(--nr-muted)]" strokeWidth={1.5} />
              {workSaved ? 'Work' : 'Add Work'}
            </button>
            <button
              type="button"
              onClick={() => navigate(passenger ? '/account' : '/login')}
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] px-3 text-xs font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-hover)]"
            >
              <Star className="h-3.5 w-3.5 text-[var(--nr-muted)]" strokeWidth={1.5} />
              Saved places
            </button>
          </div>

          <Button size="lg" fullWidth loading={loadingOptions} onClick={handleSeeOptions}>
            See ride options
            <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
          </Button>

          {/* Recent destinations with tabular distance */}
          {recentPlaces.length > 0 && (
            <div className="divide-y divide-[var(--nr-border-subtle)] border-t border-[var(--nr-border-subtle)] pt-1">
              {recentPlaces.slice(0, 5).map((place, idx) => {
                const distKm =
                  pickup && isInHyderabadServiceArea(pickup.lat, pickup.lng)
                    ? haversineKm(pickup.lat, pickup.lng, place.lat, place.lng)
                    : null
                const isSaved = savedLocations.some(
                  (s) => s.address.toLowerCase() === place.address.toLowerCase()
                )
                return (
                  <div key={`${place.address}-${idx}`} className="flex items-center gap-3 py-3">
                    <button
                      type="button"
                      onClick={() => {
                        if (!pickup) {
                          onPickupChange(place)
                          onActiveFieldChange('destination')
                        } else {
                          onDestinationChange(place)
                        }
                        clearCalculatedOptions()
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left transition-opacity hover:opacity-85"
                    >
                      <div className="flex w-12 shrink-0 flex-col items-center text-[var(--nr-muted)]">
                        <Clock className="h-4 w-4" strokeWidth={1.5} />
                        {distKm !== null && (
                          <span className="mt-1 font-mono text-xs tabular-nums">
                            {distKm.toFixed(1)} km
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[var(--nr-text)]">
                          {place.address.split(',')[0]}
                        </p>
                        <p className="truncate text-xs text-[var(--nr-muted)]">{place.address}</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSavePlaceStar(place)}
                      disabled={savingPlaceAddr === place.address}
                      aria-label={`Save ${place.address.split(',')[0]}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--nr-muted)] transition-colors hover:bg-[var(--nr-raised)] hover:text-[var(--nr-text)]"
                    >
                      <Star
                        className={`h-4 w-4 ${isSaved ? 'fill-[#ededed] text-[var(--nr-text)]' : ''}`}
                        strokeWidth={1.5}
                      />
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          {/* Set location on map */}
          <button
            type="button"
            onClick={() => onOpenMapPicker(activeField)}
            className="flex w-full items-center gap-3 border-t border-[var(--nr-border-subtle)] pt-4 text-left text-sm font-medium text-[var(--nr-text)] transition-colors hover:text-[var(--nr-text)]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border-subtle)] bg-[var(--nr-raised)] text-[var(--nr-secondary)]">
              <MapPin className="h-4 w-4" strokeWidth={1.5} />
            </span>
            <span>Set {activeField === 'pickup' ? 'pickup' : 'destination'} on map</span>
          </button>
        </div>
      )}

      {/* Compact signature route summary on steps 2 & 3 */}
      {step !== 'locations' && pickup && destination && (
        <div className="mb-4 flex items-stretch gap-3 rounded-xl border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] px-3.5 py-3 text-xs">
          <div className="flex flex-col items-center py-0.5" aria-hidden="true">
            <span className="h-2 w-2 rounded-full bg-[#4cc38a]" />
            <span className="my-1 w-px flex-1 bg-[var(--nr-border-strong)]" />
            <span className="h-2 w-2 rounded-xs bg-[#e5484d]" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="truncate font-medium text-[var(--nr-text)]">{pickup.address}</p>
            <p className="truncate text-[var(--nr-secondary)]">{destination.address}</p>
          </div>
        </div>
      )}

      {/* STEP 2: Unified Journey Choice Cards */}
      {step === 'options' && directRes && (
        <div className="animate-fade-up space-y-3">
          {/* Direct Ride */}
          <button
            type="button"
            onClick={() => handleSelectJourneyMode('direct')}
            className="flex w-full items-start justify-between gap-3 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-4 text-left transition-colors hover:border-[var(--nr-border-focus)] hover:bg-[var(--nr-raised)]"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border-subtle)] bg-[var(--nr-raised)] text-[var(--nr-text)]">
                <Car className="h-[18px] w-[18px]" strokeWidth={1.5} />
              </span>
              <div>
                <p className="text-sm font-medium text-[var(--nr-text)]">Direct Ride</p>
                <p className="mt-0.5 font-mono text-xs text-[var(--nr-secondary)] tabular-nums">
                  {formatDistance(directRes.route.distance_km)} · ~
                  {formatDuration(directRes.route.duration_min)}
                </p>
                <p className="mt-1 text-xs text-[var(--nr-muted)]">Bike, Auto, Economy &amp; Premium</p>
              </div>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-xs text-[var(--nr-muted)]">From</p>
              <p className="font-mono text-base font-medium text-[var(--nr-text)] tabular-nums">
                {cheapestDirectFare ? formatCurrency(cheapestDirectFare) : '—'}
              </p>
            </div>
          </button>

          {/* Metro + Ride */}
          {metroRes?.metro_available && metroRes.metro_plan && metroRes.comparison ? (
            <button
              type="button"
              onClick={() => handleSelectJourneyMode('metro')}
              className="flex w-full items-start justify-between gap-3 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-4 text-left transition-colors hover:border-[#4cc38a]/50 hover:bg-[var(--nr-raised)]"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border-subtle)] bg-[var(--nr-raised)] text-[var(--nr-secondary)]">
                  <TrainFront className="h-[18px] w-[18px]" strokeWidth={1.5} />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-[var(--nr-text)]">Metro + Ride</p>
                    {metroRes.comparison.cheaper_option === 'metro' && (
                      <span className="rounded-md border border-[#4cc38a]/25 bg-[#4cc38a]/12 px-1.5 py-0.5 font-mono text-xs text-[var(--nr-positive-text)] tabular-nums">
                        Save ₹{Math.abs(metroRes.comparison.cost_difference_inr)}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--nr-secondary)] tabular-nums">
                    {metroRes.metro_plan.origin_station.name} →{' '}
                    {metroRes.metro_plan.destination_station.name} · ~
                    {formatDuration(metroRes.metro_plan.total_time_min)}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {metroRes.metro_plan.metro.segments.map((seg, i) => (
                      <span
                        key={`${seg.line_id}-${i}`}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--nr-border)] bg-[var(--nr-card)] px-2 py-0.5 text-xs text-[var(--nr-text)]"
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: seg.color }}
                        />
                        {seg.line_name}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs text-[var(--nr-muted)]">Est. total</p>
                <p className="font-mono text-base font-medium text-[var(--nr-text)] tabular-nums">
                  {formatCurrency(metroRes.metro_plan.total_fare)}
                </p>
              </div>
            </button>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--nr-border)] bg-[var(--nr-bg)] px-4 py-3 text-xs text-[var(--nr-muted)]">
              <span className="font-medium text-[var(--nr-secondary)]">Metro + Ride:</span>{' '}
              {metroRes?.unavailable_reason || 'Not applicable for this route'}
            </div>
          )}

          {/* Two-Stage Ride */}
          {twoStageRes?.two_stage_available && twoStageRes.two_stage_plan ? (
            <button
              type="button"
              onClick={() => handleSelectJourneyMode('two_stage')}
              className="flex w-full items-start justify-between gap-3 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-4 text-left transition-colors hover:border-[#a78bfa]/50 hover:bg-[var(--nr-raised)]"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border-subtle)] bg-[var(--nr-raised)] text-[var(--nr-secondary)]">
                  <Split className="h-[18px] w-[18px]" strokeWidth={1.5} />
                </span>
                <div>
                  <p className="text-sm font-medium text-[var(--nr-text)]">Two-Stage Ride</p>
                  <p className="mt-0.5 text-xs text-[var(--nr-secondary)] tabular-nums">
                    Transfer at {twoStageRes.two_stage_plan.intermediate_point.name} · ~
                    {formatDuration(twoStageRes.two_stage_plan.combined_time_min)}
                  </p>
                  <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-[var(--nr-positive-text)]">
                    <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Both drivers confirm before trip starts
                  </p>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs text-[var(--nr-muted)]">Est. total</p>
                <p className="font-mono text-base font-medium text-[var(--nr-text)] tabular-nums">
                  {formatCurrency(twoStageRes.two_stage_plan.combined_fare)}
                </p>
              </div>
            </button>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--nr-border)] bg-[var(--nr-bg)] px-4 py-3 text-xs text-[var(--nr-muted)]">
              <span className="font-medium text-[var(--nr-secondary)]">Two-Stage Ride:</span>{' '}
              {twoStageRes?.unavailable_reason ||
                'No split transfer option needed or available for this route'}
            </div>
          )}

          {errorMsg && <StatusBanner variant="warning">{errorMsg}</StatusBanner>}
        </div>
      )}

      {/* STEP 3: Vehicle Selection + Breakdown + Confirm */}
      {step === 'vehicles' && directRes && (
        <div className="animate-fade-up space-y-3">
          {selectedMode === 'metro' && metroRes?.metro_plan && (
            <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3.5 text-xs text-[var(--nr-secondary)]">
              <p className="flex items-center gap-2 font-medium text-[var(--nr-text)]">
                <span className="h-2 w-2 rounded-full bg-[#4cc38a]" />
                {metroRes.metro_plan.origin_station.name} →{' '}
                {metroRes.metro_plan.destination_station.name}
              </p>
              <p className="mt-1 font-mono tabular-nums">
                First-mile {formatCurrency(metroRes.metro_plan.first_mile.estimated_fare)} + Metro{' '}
                {formatCurrency(metroRes.metro_plan.metro.fare_inr)} + Last-mile{' '}
                {formatCurrency(metroRes.metro_plan.last_mile.estimated_fare)}
              </p>
              <p className="mt-1 text-xs text-[var(--nr-muted)]">
                Estimated metro time and slab fare (HMRL-derived prototype data, no live tracking)
              </p>
            </div>
          )}

          {selectedMode === 'two_stage' && twoStageRes?.two_stage_plan && (
            <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3.5 text-xs text-[var(--nr-secondary)]">
              <p className="flex items-center gap-2 font-medium text-[var(--nr-text)]">
                <span className="h-2 w-2 rounded-full bg-[#a78bfa]" />
                Transfer hub: {twoStageRes.two_stage_plan.intermediate_point.name}
              </p>
              <p className="mt-1 font-mono tabular-nums">
                Leg 1 {formatCurrency(twoStageRes.two_stage_plan.stage_1.estimated_fare)} + Leg 2{' '}
                {formatCurrency(twoStageRes.two_stage_plan.stage_2.estimated_fare)} · ~
                {formatDuration(twoStageRes.two_stage_plan.combined_time_min)}
              </p>
              <p className="mt-1 text-xs text-[var(--nr-muted)]">
                Both drivers must explicitly accept before the split journey is confirmed
              </p>
            </div>
          )}

          <div className="space-y-2">
            {directRes.categories.map((cat) => {
              const selected = selectedCategory === cat.id
              const displayedFare =
                selectedMode === 'direct'
                  ? cat.estimated_fare
                  : selectedMode === 'metro' && selected && metroRes?.metro_plan
                    ? metroRes.metro_plan.total_fare
                    : selectedMode === 'two_stage' && selected && twoStageRes?.two_stage_plan
                      ? twoStageRes.two_stage_plan.combined_fare
                      : null
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => void handleSelectVehicle(cat.id)}
                  className={`flex w-full items-center gap-3.5 rounded-xl border p-3.5 text-left transition-colors ${
                    selected
                      ? 'border-[var(--nr-border-focus)] bg-[var(--nr-raised)] shadow-[inset_0_1px_0_var(--nr-raised-inset)]'
                      : 'border-[var(--nr-border)] bg-[var(--nr-bg)] hover:border-[var(--nr-border-strong)] hover:bg-[var(--nr-card)]'
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border ${
                      selected
                        ? 'border-[var(--nr-border)] bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]'
                        : 'border-[var(--nr-border-subtle)] bg-[var(--nr-raised)] text-[var(--nr-secondary)]'
                    }`}
                  >
                    <VehicleIcon id={cat.id} className="h-[18px] w-[18px]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--nr-text)]">{cat.name}</span>
                      <span className="inline-flex items-center gap-1 font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                        <Users className="h-3.5 w-3.5" strokeWidth={1.5} />
                        {cat.capacity}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[var(--nr-muted)]">{cat.description}</p>
                    <p className="mt-0.5 font-mono text-xs text-[var(--nr-secondary)] tabular-nums">
                      {cat.online_drivers_count > 0
                        ? `${cat.online_drivers_count} nearby`
                        : 'No drivers nearby'}
                      {selectedMode === 'direct'
                        ? ` · ~${formatDuration(cat.duration_min)} est.`
                        : selectedMode === 'metro' && selected && metroRes?.metro_plan
                          ? ` · ~${formatDuration(metroRes.metro_plan.total_time_min)} est.`
                          : selectedMode === 'two_stage' && selected && twoStageRes?.two_stage_plan
                            ? ` · ~${formatDuration(twoStageRes.two_stage_plan.combined_time_min)} est.`
                            : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    {updatingModeFare && selected ? (
                      <Loader2
                        className="h-4 w-4 animate-spin text-[var(--nr-muted)]"
                        strokeWidth={1.5}
                      />
                    ) : displayedFare !== null ? (
                      <p className="font-mono text-base font-medium text-[var(--nr-text)] tabular-nums">
                        {formatCurrency(displayedFare)}
                      </p>
                    ) : (
                      <p className="text-xs font-medium text-[var(--nr-muted)]">Select</p>
                    )}
                  </div>
                </button>
              )
            })}
          </div>

          {errorMsg && <StatusBanner variant="warning">{errorMsg}</StatusBanner>}

          <Button
            size="lg"
            fullWidth
            loading={bookingLoading}
            disabled={
              updatingModeFare ||
              (selectedMode === 'metro' && !metroRes?.metro_available) ||
              (selectedMode === 'two_stage' && !twoStageRes?.two_stage_available)
            }
            onClick={() => void handleConfirmBooking()}
          >
            <Check className="h-4 w-4" strokeWidth={1.5} />
            {!user
              ? 'Sign in & confirm'
              : selectedMode === 'direct'
                ? `Confirm ${activeDirectCat?.name || 'ride'}`
                : selectedMode === 'metro'
                  ? 'Book Metro + Ride'
                  : 'Request both drivers'}
          </Button>
        </div>
      )}
    </div>
  )
}
