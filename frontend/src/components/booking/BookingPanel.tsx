import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Bookmark, Check, Clock, Route, Sparkles } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { locationApi } from '../../services/locationApi'
import { rideApi } from '../../services/rideApi'
import { savePendingBooking } from '../../utils/pendingBooking'
import type {
  Booking,
  FareEstimateResponse,
  LocationPoint,
  PassengerUser,
  RideCategoryId,
  RouteInfo,
} from '../../types'
import { formatCurrency, formatDistance, formatDuration } from '../../utils/format'
import { Button } from '../common/Button'
import { StatusBanner } from '../common/Feedback'
import { LocationInput } from './LocationInput'
import { RideCategoryCard } from './RideCategoryCard'

interface BookingPanelProps {
  pickup: LocationPoint | null
  destination: LocationPoint | null
  onPickupChange: (loc: LocationPoint | null) => void
  onDestinationChange: (loc: LocationPoint | null) => void
  onRouteChange: (route: RouteInfo | null) => void
  onActiveFieldChange?: (field: 'pickup' | 'destination') => void
  activeField?: 'pickup' | 'destination'
  onBookingCreated?: (booking: Booking) => void
  initialCategory?: RideCategoryId
  autoEstimateOnMount?: boolean
  compact?: boolean
}

export function BookingPanel({
  pickup,
  destination,
  onPickupChange,
  onDestinationChange,
  onRouteChange,
  onActiveFieldChange,
  activeField = 'pickup',
  onBookingCreated,
  initialCategory = 'economy',
  autoEstimateOnMount = false,
  compact = false,
}: BookingPanelProps) {
  const { user } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()

  const [locating, setLocating] = useState(false)
  const [estimating, setEstimating] = useState(false)
  const [bookingLoading, setBookingLoading] = useState(false)
  const [estimate, setEstimate] = useState<FareEstimateResponse | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<RideCategoryId>(initialCategory)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [step, setStep] = useState<'locations' | 'categories' | 'confirm'>('locations')
  const [didAutoEstimate, setDidAutoEstimate] = useState(false)

  useEffect(() => {
    setSelectedCategory(initialCategory)
  }, [initialCategory])

  useEffect(() => {
    if (autoEstimateOnMount && !didAutoEstimate && pickup && destination) {
      setDidAutoEstimate(true)
      setEstimating(true)
      setErrorMsg(null)
      rideApi
        .estimate(pickup, destination)
        .then((res) => {
          setEstimate(res)
          onRouteChange(res.route)
          setStep('categories')
        })
        .catch((err) => {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to estimate fares.')
        })
        .finally(() => setEstimating(false))
    }
  }, [autoEstimateOnMount, didAutoEstimate, pickup, destination, onRouteChange])

  const savedLocations =
    user?.role === 'passenger' ? (user as PassengerUser).saved_locations || [] : []

  const resetEstimate = () => {
    setEstimate(null)
    setStep('locations')
    onRouteChange(null)
    setErrorMsg(null)
  }

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      showToast('Geolocation is not supported by your browser.', 'error')
      return
    }
    setLocating(true)
    setErrorMsg(null)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords
        try {
          const res = await locationApi.reverse(latitude, longitude)
          const loc: LocationPoint = {
            address: res.result.short_name || res.result.display_name,
            lat: latitude,
            lng: longitude,
          }
          onPickupChange(loc)
          resetEstimate()
          if (res.error) {
            showToast('Location detected, using coordinates (address service unavailable).', 'info')
          } else {
            showToast('Current location set as pickup.', 'success')
          }
        } catch {
          onPickupChange({
            address: `Current location (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`,
            lat: latitude,
            lng: longitude,
          })
          resetEstimate()
          showToast('Coordinates captured for pickup.', 'info')
        } finally {
          setLocating(false)
        }
      },
      (err) => {
        setLocating(false)
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Please search or click on the map.'
            : 'Unable to fetch your current location.'
        setErrorMsg(msg)
        showToast(msg, 'error')
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  const handleSeePrices = async () => {
    setErrorMsg(null)
    if (!pickup) {
      setErrorMsg('Please select a pickup location from suggestions, GPS, or the map.')
      return
    }
    if (!destination) {
      setErrorMsg('Please select a destination from suggestions or the map.')
      return
    }

    setEstimating(true)
    try {
      const res = await rideApi.estimate(pickup, destination)
      setEstimate(res)
      onRouteChange(res.route)
      setStep('categories')
      if (res.categories.length > 0 && !res.categories.some((c) => c.id === selectedCategory)) {
        setSelectedCategory(res.categories[0].id)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to estimate fares.'
      setErrorMsg(msg)
    } finally {
      setEstimating(false)
    }
  }

  const handleConfirmBooking = async () => {
    if (!user) {
      if (pickup && destination) {
        savePendingBooking({ pickup, destination, category: selectedCategory })
      }
      showToast('Please log in as a passenger. Your selected route will be restored.', 'info')
      navigate('/login?role=passenger', {
        state: {
          from: '/ride',
          pendingBooking: pickup && destination ? { pickup, destination, category: selectedCategory } : undefined,
        },
      })
      return
    }
    if (user.role !== 'passenger') {
      showToast('Switch to a passenger account to book a ride.', 'error')
      return
    }
    if (!pickup || !destination) {
      setErrorMsg('Pickup and destination are required.')
      return
    }

    setBookingLoading(true)
    setErrorMsg(null)
    try {
      const res = await rideApi.create(pickup, destination, selectedCategory)
      showToast(`Ride booked! Code: ${res.booking.booking_code}`, 'success')
      if (onBookingCreated) {
        onBookingCreated(res.booking)
      } else {
        navigate('/ride')
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create booking.'
      setErrorMsg(msg)
      showToast(msg, 'error')
    } finally {
      setBookingLoading(false)
    }
  }

  const selectedCatObj = estimate?.categories.find((c) => c.id === selectedCategory) || null

  return (
    <div
      className={`flex flex-col rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] shadow-sm ${
        compact ? 'p-5' : 'p-6 sm:p-7'
      }`}
    >
      <div className="mb-5">
        <h2 className={`${compact ? 'text-xl' : 'text-2xl sm:text-3xl'} font-bold tracking-tight text-[var(--nr-text)]`}>
          {step === 'locations' && 'Go anywhere with NextRide AI'}
          {step === 'categories' && 'Choose a ride'}
          {step === 'confirm' && 'Confirm your ride'}
        </h2>
        <p className="mt-1 text-sm text-[var(--nr-muted)]">
          {step === 'locations' &&
            'Enter pickup and destination, use GPS, or click directly on the map.'}
          {step === 'categories' &&
            'Estimated fares and pickup times for your selected route.'}
          {step === 'confirm' && 'Review trip details before sending your booking request.'}
        </p>
      </div>

      {/* Location Inputs (always editable in step 1, collapsible summary after) */}
      <div className="relative space-y-2.5">
        <LocationInput
          label="Pickup location"
          placeholder="Search pickup or click map"
          value={pickup}
          onChange={(loc) => {
            onPickupChange(loc)
            resetEstimate()
          }}
          markerVariant="pickup"
          showCurrentLocation
          onUseCurrentLocation={handleUseCurrentLocation}
          locating={locating}
          onFocusField={() => onActiveFieldChange?.('pickup')}
          isActive={activeField === 'pickup'}
        />

        <LocationInput
          label="Destination"
          placeholder="Where to?"
          value={destination}
          onChange={(loc) => {
            onDestinationChange(loc)
            resetEstimate()
          }}
          markerVariant="destination"
          onFocusField={() => onActiveFieldChange?.('destination')}
          isActive={activeField === 'destination'}
        />
      </div>

      {/* Saved location shortcuts for signed-in passengers */}
      {step === 'locations' && savedLocations.length > 0 && (
        <div className="mt-3.5">
          <p className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-[var(--nr-muted)]">
            <Bookmark className="h-3 w-3" />
            Saved places
          </p>
          <div className="flex flex-wrap gap-1.5">
            {savedLocations.map((loc) => (
              <button
                key={loc.id}
                type="button"
                onClick={() => {
                  const pt: LocationPoint = { address: loc.address, lat: loc.lat, lng: loc.lng }
                  if (!pickup) {
                    onPickupChange(pt)
                  } else {
                    onDestinationChange(pt)
                  }
                  resetEstimate()
                }}
                className="rounded-full border border-[var(--nr-border)] bg-[var(--nr-bg)] px-3 py-1 text-xs font-medium text-[var(--nr-text)] transition hover:border-neutral-950 hover:bg-neutral-950 hover:text-[var(--nr-text)]"
              >
                {loc.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {errorMsg && (
        <StatusBanner variant="warning" className="mt-4">
          {errorMsg}
        </StatusBanner>
      )}

      {step === 'locations' && (
        <div className="mt-5">
          <Button
            size="lg"
            fullWidth
            loading={estimating}
            onClick={handleSeePrices}
          >
            See ride options & fares
            <ArrowRight className="h-4 w-4" />
          </Button>
          <p className="mt-2.5 text-center text-[11px] text-[var(--nr-muted)]">
            Tip: Click anywhere on the map to drop your {activeField} pin.
          </p>
        </div>
      )}

      {/* Step 2: Ride category list */}
      {step === 'categories' && estimate && (
        <div className="animate-fade-up mt-5 space-y-3">
          {estimate.route.is_fallback && estimate.route.notice && (
            <StatusBanner variant="warning">{estimate.route.notice}</StatusBanner>
          )}

          <div className="flex items-center justify-between rounded-xl bg-[var(--nr-bg)] px-3.5 py-2.5 text-xs text-[var(--nr-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Route className="h-3.5 w-3.5 text-[var(--nr-muted)]" />
              {formatDistance(estimate.route.distance_km)}
              {estimate.route.is_fallback ? ' (approx.)' : ' via road'}
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Clock className="h-3.5 w-3.5 text-[var(--nr-muted)]" />
              {formatDuration(estimate.route.duration_min)}
            </span>
          </div>

          <div className="space-y-2">
            {estimate.categories.map((cat) => (
              <RideCategoryCard
                key={cat.id}
                category={cat}
                selected={selectedCategory === cat.id}
                onSelect={() => setSelectedCategory(cat.id)}
              />
            ))}
          </div>

          <StatusBanner variant="info">
            <span className="inline-flex items-center gap-1">
              <Sparkles className="h-3 w-3 shrink-0" />
              Fares shown are estimated from route distance and time.
            </span>
          </StatusBanner>

          <Button
            size="lg"
            fullWidth
            onClick={() => setStep('confirm')}
            disabled={!selectedCatObj}
          >
            Continue with {selectedCatObj?.name}
            {selectedCatObj && (
              <span className="ml-1 opacity-80">
                · {formatCurrency(selectedCatObj.estimated_fare, selectedCatObj.currency)}
              </span>
            )}
          </Button>
        </div>
      )}

      {/* Step 3: Confirmation summary */}
      {step === 'confirm' && estimate && selectedCatObj && (
        <div className="animate-fade-up mt-5 space-y-4">
          <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-[var(--nr-muted)]">
                  Selected ride
                </p>
                <p className="mt-0.5 text-lg font-bold text-[var(--nr-text)]">
                  {selectedCatObj.name}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-[var(--nr-muted)]">Estimated fare</p>
                <p className="text-2xl font-bold text-[var(--nr-text)]">
                  {formatCurrency(selectedCatObj.estimated_fare, selectedCatObj.currency)}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-1.5 border-t border-[var(--nr-border)] pt-3 text-xs text-[var(--nr-secondary)]">
              <div className="flex justify-between">
                <span>Base fare</span>
                <span>{formatCurrency(selectedCatObj.fare_breakdown.base_fare)}</span>
              </div>
              <div className="flex justify-between">
                <span>Distance ({formatDistance(selectedCatObj.distance_km)})</span>
                <span>{formatCurrency(selectedCatObj.fare_breakdown.distance_charge)}</span>
              </div>
              <div className="flex justify-between">
                <span>Duration ({formatDuration(selectedCatObj.duration_min)})</span>
                <span>{formatCurrency(selectedCatObj.fare_breakdown.time_charge)}</span>
              </div>
              <div className="flex justify-between border-t border-[var(--nr-border)] pt-1.5 font-medium text-[var(--nr-text)]">
                <span>Pickup ETA</span>
                <span>
                  {selectedCatObj.eta_min}-{selectedCatObj.eta_max} min
                </span>
              </div>
            </div>
          </div>

          <div className="flex gap-2.5">
            <Button
              variant="secondary"
              size="lg"
              onClick={() => setStep('categories')}
              disabled={bookingLoading}
            >
              Back
            </Button>
            <Button
              variant="primary"
              size="lg"
              fullWidth
              loading={bookingLoading}
              onClick={handleConfirmBooking}
            >
              <Check className="h-4 w-4" />
              {user ? 'Confirm booking' : 'Sign in & book'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
