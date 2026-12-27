import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Bell,
  Bike,
  Briefcase,
  Car,
  CarFront,
  ChevronDown,
  ChevronRight,
  Clock,
  Crown,
  Home,
  Search,
  Split,
  TrainFront,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { locationApi } from '../services/locationApi'
import { passengerApi } from '../services/rideApi'
import { RideMap } from '../components/map/RideMap'
import { Modal } from '../components/common/Feedback'
import { PassengerAppShell } from '../components/layout/PassengerAppShell'
import {
  HYDERABAD_CENTER,
  SERVICE_AREA_MESSAGE,
  getRecentDestinations,
  isInHyderabadServiceArea,
} from '../utils/serviceArea'
import type { Booking, LocationPoint, PassengerUser, RideCategoryId } from '../types'

const VEHICLE_SHORTCUTS: Array<{
  id: RideCategoryId
  label: string
  icon: typeof Car
}> = [
  { id: 'bike', label: 'Bike', icon: Bike },
  { id: 'auto', label: 'Auto', icon: CarFront },
  { id: 'economy', label: 'Economy', icon: Car },
  { id: 'premium', label: 'Premium', icon: Crown },
]

export function HomePage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  const [currentPickup, setCurrentPickup] = useState<LocationPoint | null>(null)
  const [currentGps, setCurrentGps] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null)
  const [locationLabel, setLocationLabel] = useState('Hyderabad')
  const [locating, setLocating] = useState(false)
  const [locationHint, setLocationHint] = useState<string | null>(null)

  const [recentPlaces, setRecentPlaces] = useState<LocationPoint[]>(() => getRecentDestinations())
  const [recentRides, setRecentRides] = useState<Booking[]>([])
  const [inboxOpen, setInboxOpen] = useState(false)

  const savedLocations =
    user?.role === 'passenger' ? (user as PassengerUser).saved_locations || [] : []

  const detectLocation = useCallback((silent = false) => {
    if (!navigator.geolocation) {
      if (!silent) setLocationHint('Location access is not available here. Set pickup in planner')
      return
    }
    setLocating(true)
    setLocationHint(null)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude, accuracy } = pos.coords
        if (typeof accuracy === 'number' && accuracy > 25000) {
          setLocating(false)
          if (!silent) setLocationHint('Coarse GPS detected. Choose your pickup manually')
          return
        }
        if (!isInHyderabadServiceArea(latitude, longitude)) {
          setLocating(false)
          setLocationLabel('Outside Hyderabad')
          if (!silent) setLocationHint(SERVICE_AREA_MESSAGE)
          return
        }
        setCurrentGps({ lat: latitude, lng: longitude, accuracy })
        try {
          const rev = await locationApi.reverse(latitude, longitude)
          const readable = rev.result.short_name || rev.result.display_name
          if (readable && rev.result.in_service_area !== false) {
            setLocationLabel(readable)
            setCurrentPickup({ address: readable, lat: latitude, lng: longitude })
          }
        } catch {
          setLocationLabel('Hyderabad')
        } finally {
          setLocating(false)
        }
      },
      () => {
        setLocating(false)
        if (!silent) setLocationHint('Location permission denied. Tap "Where to?" to enter manually')
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    )
  }, [])

  useEffect(() => {
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((res) => {
          if (res.state === 'granted') detectLocation(true)
        })
        .catch(() => {})
    }
  }, [detectLocation])

  useEffect(() => {
    if (user?.role !== 'passenger') return
    passengerApi
      .rides()
      .then((res) => {
        setRecentRides(res.rides.slice(0, 4))
        const uniqueDest: LocationPoint[] = []
        for (const r of res.rides) {
          if (
            isInHyderabadServiceArea(r.destination.lat, r.destination.lng) &&
            !uniqueDest.some(
              (d) => d.address.toLowerCase() === r.destination.address.toLowerCase()
            )
          ) {
            uniqueDest.push(r.destination)
          }
          if (uniqueDest.length >= 3) break
        }
        if (uniqueDest.length > 0) setRecentPlaces(uniqueDest)
      })
      .catch(() => {})
  }, [user])

  const openPlanner = (options?: {
    destination?: LocationPoint
    mode?: 'direct' | 'metro' | 'two_stage'
    category?: RideCategoryId
  }) => {
    const params = new URLSearchParams()
    if (options?.mode && options.mode !== 'direct') params.set('mode', options.mode)
    if (options?.category) params.set('category', options.category)
    const qs = params.toString()
    navigate(`/ride${qs ? `?${qs}` : ''}`, {
      state:
        options?.destination || currentPickup
          ? {
              pendingBooking: {
                pickup: currentPickup,
                destination: options?.destination || null,
                category: options?.category || 'economy',
                journeyMode: options?.mode || 'direct',
              },
            }
          : undefined,
    })
  }

  return (
    <PassengerAppShell>
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 md:pt-8 lg:px-8">
        <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
          {/* Primary Home Column */}
          <div className="min-w-0 space-y-5 lg:col-span-5">
            {/* Top Bar: Current location + Updates */}
            <div className="flex min-w-0 items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => detectLocation(false)}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-[8px] py-1.5 pr-2 text-left transition-colors hover:bg-[var(--nr-card)]"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#3b82f6]" />
                <span className="truncate text-sm font-medium text-[var(--nr-text)]">
                  {locating ? 'Locating…' : locationLabel}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-[var(--nr-muted)]" strokeWidth={1.5} />
              </button>

              <button
                type="button"
                onClick={() => setInboxOpen(true)}
                aria-label="Open notifications"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[var(--nr-border)] bg-[var(--nr-card)] text-[var(--nr-secondary)] transition-colors hover:bg-[var(--nr-raised)] hover:text-[var(--nr-text)]"
              >
                <Bell className="h-[18px] w-[18px]" strokeWidth={1.5} />
              </button>
            </div>

            {locationHint && (
              <p className="rounded-[10px] border border-[var(--nr-border)] bg-[var(--nr-card)] px-3.5 py-2.5 text-xs text-[var(--nr-secondary)]">
                {locationHint}
              </p>
            )}

            {/* Service Selector */}
            <div className="border-b border-[var(--nr-border)]">
              <button
                type="button"
                onClick={() => openPlanner()}
                className="inline-flex items-center gap-2 border-b-2 border-[var(--nr-accent)] pb-2.5 text-sm font-medium text-[var(--nr-text)]"
              >
                <Car className="h-[18px] w-[18px] text-[var(--nr-text)]" strokeWidth={1.5} />
                Ride
              </button>
            </div>

            {/* Prominent "Where to?" search bar */}
            <button
              type="button"
              onClick={() => openPlanner()}
              className="flex h-12 w-full items-center gap-3 rounded-xl border border-[var(--nr-border-mid)] bg-[var(--nr-card)] px-4 text-left transition-colors hover:border-[var(--nr-border-strong)] hover:bg-[var(--nr-raised)]"
            >
              <Search className="h-[18px] w-[18px] shrink-0 text-[var(--nr-muted)]" strokeWidth={1.5} />
              <span className="flex-1 text-[15px] font-medium text-[var(--nr-text)]">Where to?</span>
              <span className="rounded-md border border-[var(--nr-border)] bg-[var(--nr-raised)] px-2.5 py-1 text-xs font-medium text-[var(--nr-secondary)]">
                Plan
              </span>
            </button>

            {/* Recent Destinations (real history only) */}
            {recentPlaces.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)]">
                {recentPlaces.slice(0, 3).map((place, idx) => (
                  <button
                    key={`${place.address}-${idx}`}
                    type="button"
                    onClick={() => openPlanner({ destination: place })}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--nr-raised)] ${
                      idx > 0 ? 'border-t border-[var(--nr-border-subtle)]' : ''
                    }`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--nr-raised)] text-[var(--nr-muted)]">
                      <Clock className="h-4 w-4" strokeWidth={1.5} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[var(--nr-text)]">
                        {place.address.split(',')[0]}
                      </p>
                      <p className="truncate text-xs text-[var(--nr-muted)]">{place.address}</p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--nr-muted)]" strokeWidth={1.5} />
                  </button>
                ))}
              </div>
            )}

            {/* Home & Work Shortcuts */}
            <div className="grid grid-cols-2 gap-3">
              {(['Home', 'Work'] as const).map((label) => {
                const match = savedLocations.find(
                  (s) => s.label.toLowerCase() === label.toLowerCase()
                )
                const Icon = label === 'Home' ? Home : Briefcase
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      if (match && isInHyderabadServiceArea(match.lat, match.lng)) {
                        openPlanner({
                          destination: {
                            address: match.address,
                            lat: match.lat,
                            lng: match.lng,
                          },
                        })
                      } else if (user?.role === 'passenger') {
                        navigate('/account')
                      } else {
                        navigate('/login')
                      }
                    }}
                    className="flex items-center gap-3 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--nr-raised)]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--nr-raised)] text-[var(--nr-secondary)]">
                      <Icon className="h-4 w-4" strokeWidth={1.5} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--nr-text)]">
                        {match ? label : `Add ${label}`}
                      </p>
                      <p className="truncate text-xs text-[var(--nr-muted)]">
                        {match ? match.address.split(',')[0] : 'Saved place'}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>

            {/* Quiet NextRide Transit Card with Signature Route-Node Grammar */}
            <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[var(--nr-positive-text)]">Hyderabad transit</p>
                  <h2 className="text-lg font-medium leading-snug text-[var(--nr-text)]">
                    Compare Direct, Metro + Ride &amp; Two-Stage
                  </h2>
                  <p className="text-sm leading-relaxed text-[var(--nr-secondary)]">
                    Plan door-to-door, metro-assisted, and split outer-corridor trips in one flow
                    with dual-driver confirmation safeguards.
                  </p>
                </div>
                <div className="hidden shrink-0 flex-col items-center gap-1 pt-1 sm:flex" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--nr-accent)]" />
                  <span className="h-5 w-px bg-[var(--nr-border-strong)]" />
                  <TrainFront className="h-4 w-4 text-[var(--nr-secondary)]" strokeWidth={1.5} />
                  <span className="h-5 w-px bg-[var(--nr-border-strong)]" />
                  <Split className="h-4 w-4 text-[var(--nr-secondary)]" strokeWidth={1.5} />
                  <span className="h-5 w-px bg-[var(--nr-border-strong)]" />
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#4cc38a]" />
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openPlanner({ mode: 'metro' })}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-[var(--nr-accent)] px-3.5 text-xs font-medium text-[var(--nr-accent-fg)] transition-colors hover:bg-[var(--nr-accent-hover)]"
                >
                  Try Metro + Ride
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => openPlanner({ mode: 'two_stage' })}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] px-3.5 text-xs font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-hover)]"
                >
                  Two-Stage Ride
                </button>
              </div>
            </div>

            {/* Recommended Vehicle Shortcuts */}
            <div>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-medium text-[var(--nr-text)]">Vehicle shortcuts</h2>
                <Link
                  to="/services"
                  className="inline-flex items-center gap-0.5 text-xs text-[var(--nr-muted)] transition-colors hover:text-[var(--nr-text)]"
                >
                  See all
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Link>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {VEHICLE_SHORTCUTS.map((item) => {
                  const Icon = item.icon
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openPlanner({ category: item.id })}
                      className="flex flex-col items-center gap-2 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)] px-2 py-3 transition-colors hover:bg-[var(--nr-raised)]"
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-[var(--nr-raised)] text-[var(--nr-secondary)]">
                        <Icon className="h-[18px] w-[18px]" strokeWidth={1.5} />
                      </span>
                      <span className="text-xs font-medium text-[var(--nr-text)]">{item.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Mobile compact map preview */}
            <div className="lg:hidden">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-medium text-[var(--nr-text)]">Around Hyderabad</p>
                <button
                  type="button"
                  onClick={() => openPlanner()}
                  className="text-xs text-[var(--nr-muted)] transition-colors hover:text-[var(--nr-text)]"
                >
                  Open planner
                </button>
              </div>
              <RideMap
                currentLocation={currentGps}
                defaultCenter={HYDERABAD_CENTER}
                defaultZoom={13}
                className="h-[220px] w-full"
                clickHint="Hyderabad"
              />
            </div>
          </div>

          {/* Desktop Right Column: Live Dark Hyderabad Map */}
          <div className="hidden min-w-0 lg:col-span-7 lg:block">
            <RideMap
              currentLocation={currentGps}
              defaultCenter={HYDERABAD_CENTER}
              defaultZoom={13}
              className="h-[calc(100vh-140px)] min-h-[540px] max-h-[700px] w-full"
              clickHint="Hyderabad service area"
            />
          </div>
        </div>
      </div>

      <Modal open={inboxOpen} onClose={() => setInboxOpen(false)} title="Updates">
        {recentRides.length === 0 ? (
          <p className="text-sm text-[var(--nr-secondary)]">
            No trip updates yet. Notifications about bookings and driver assignments appear here.
          </p>
        ) : (
          <div className="space-y-2">
            {recentRides.map((ride) => (
              <Link
                key={ride.id}
                to="/activity"
                onClick={() => setInboxOpen(false)}
                className="block rounded-[10px] border border-[var(--nr-border)] bg-[var(--nr-raised)] p-3.5 transition-colors hover:border-[var(--nr-border-strong)]"
              >
                <p className="font-mono text-xs text-[var(--nr-secondary)] tabular-nums">
                  {ride.booking_code} · {ride.status.replace('_', ' ')}
                </p>
                <p className="mt-1 truncate text-sm font-medium text-[var(--nr-text)]">
                  {ride.destination.address}
                </p>
              </Link>
            ))}
          </div>
        )}
      </Modal>
    </PassengerAppShell>
  )
}
