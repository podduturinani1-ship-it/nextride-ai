import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useAuth } from './AuthContext'
import { useToast } from './ToastContext'
import { ApiRequestError } from '../services/api'
import { locationApi } from '../services/locationApi'
import { driverApi, rideApi } from '../services/rideApi'
import type { Booking, DriverEarnings, DriverUser, RouteInfo } from '../types'
import { formatCurrency, isTodayKolkata } from '../utils/format'

export type DriverConnectionStatus =
  | 'online'
  | 'offline'
  | 'on_ride'
  | 'reconnecting'
  | 'device_offline'
export type DriverBusyAction = 'accept' | 'decline' | 'start' | 'complete' | 'cancel' | null
export type DriverGpsState =
  | 'getting'
  | 'active'
  | 'unavailable'
  | 'permission_required'
export type DriverRouteTarget = 'pickup' | 'destination' | null

export interface TodaySummary {
  grossFares: number
  completedCount: number
  cappedAtFifty: boolean
}

interface DriverContextValue {
  driver: DriverUser
  incoming: Booking[]
  activeRide: Booking | null
  completedSummary: Booking | null
  dismissCompletionSummary: () => void
  earnings: DriverEarnings | null
  earningsError: string | null
  rides: Booking[]
  ridesError: string | null
  ridesLoading: boolean
  todaySummary: TodaySummary | null
  route: RouteInfo | null
  routeTarget: DriverRouteTarget
  routeUnavailable: boolean
  gpsState: DriverGpsState
  gpsReady: boolean
  gpsError: string | null
  gpsVerifiedLocation: DriverUser['current_location']
  loading: boolean
  toggling: boolean
  busyBookingId: string | null
  busyAction: DriverBusyAction
  pollError: string | null
  sessionExpired: boolean
  deviceOnline: boolean
  connectionStatus: DriverConnectionStatus
  announcement: string
  refreshAll: () => Promise<void>
  refreshEarnings: () => Promise<void>
  refreshRides: () => Promise<void>
  toggleAvailability: () => Promise<void>
  retryGps: () => void
  acceptRequest: (bookingId: string) => Promise<boolean>
  declineRequest: (bookingId: string) => Promise<boolean>
  startActiveRide: () => Promise<boolean>
  completeActiveRide: () => Promise<boolean>
  cancelActiveRide: (reason?: string) => Promise<boolean>
}

const DriverContext = createContext<DriverContextValue | null>(null)

function approxMetersBetween(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
) {
  const R = 6371000
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const lat1 = (a.lat * Math.PI) / 180
  const lat2 = (b.lat * Math.PI) / 180
  const x =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x))
}

export function DriverProvider({ children }: { children: React.ReactNode }) {
  const { user, updateLocalUser, logout } = useAuth()
  const { showToast } = useToast()
  const driver = user as DriverUser

  const [incoming, setIncoming] = useState<Booking[]>([])
  const [activeRide, setActiveRide] = useState<Booking | null>(null)
  const [completedSummary, setCompletedSummary] = useState<Booking | null>(null)
  const [earnings, setEarnings] = useState<DriverEarnings | null>(null)
  const [earningsError, setEarningsError] = useState<string | null>(null)
  const [rides, setRides] = useState<Booking[]>([])
  const [ridesError, setRidesError] = useState<string | null>(null)
  const [ridesLoading, setRidesLoading] = useState(true)
  const [route, setRoute] = useState<RouteInfo | null>(null)
  const [routeTarget, setRouteTarget] = useState<DriverRouteTarget>(null)
  const [routeUnavailable, setRouteUnavailable] = useState(false)

  // Strict GPS lifecycle: NEVER assume permission or treat seeded coordinates as verified GPS.
  const [gpsState, setGpsState] = useState<DriverGpsState>(() =>
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'getting' : 'unavailable'
  )
  const [gpsReady, setGpsReady] = useState(false)
  const [gpsError, setGpsError] = useState<string | null>(null)
  const [gpsAttempt, setGpsAttempt] = useState(0)

  const [loading, setLoading] = useState(true)
  const [toggling, setToggling] = useState(false)
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState<DriverBusyAction>(null)
  const [pollError, setPollError] = useState<string | null>(null)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [deviceOnline, setDeviceOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )
  const [announcement, setAnnouncement] = useState('')

  const pollFailuresRef = useRef(0)
  const lastRouteKeyRef = useRef<string | null>(null)
  const lastRouteOriginRef = useRef<{ lat: number; lng: number } | null>(null)
  const driverLocRef = useRef(driver.current_location)
  const driverOnlineRef = useRef(driver.is_online)
  const activeRideRef = useRef<Booking | null>(activeRide)
  const lastGpsPushMsRef = useRef(0)
  const lastGeocodeRef = useRef<{ lat: number; lng: number; label: string } | null>(null)
  const prevIncomingIdsRef = useRef<Set<string>>(new Set())
  const prevActiveStatusRef = useRef<string | null>(null)
  const authExpiredRef = useRef(false)
  const autoOfflineInFlightRef = useRef(false)

  driverLocRef.current = driver.current_location
  driverOnlineRef.current = driver.is_online
  activeRideRef.current = activeRide

  // Expose ONLY verified, non-simulated GPS location to the driver map.
  const gpsVerifiedLocation = useMemo(() => {
    const loc = driver.current_location
    if (!loc || !gpsReady) return null
    if (loc.source !== 'gps') return null
    if ((loc.label || '').toLowerCase().includes('(simulated)')) return null
    return loc
  }, [driver.current_location, gpsReady])

  useEffect(() => {
    const goOnline = () => setDeviceOnline(true)
    const goOffline = () => setDeviceOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  const handleAuthError = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiRequestError && err.status === 401) {
        if (!authExpiredRef.current) {
          authExpiredRef.current = true
          setSessionExpired(true)
          setPollError('Your session expired. Sign in again to continue.')
          showToast('Session expired. Please sign in again.', 'error')
          logout()
        }
        return true
      }
      return false
    },
    [logout, showToast]
  )

  const safelyPauseOnlineOnGpsLoss = useCallback(
    async (reason: string) => {
      if (authExpiredRef.current) return
      // Never break an already active ride — only prevent new allocations when idle.
      if (!driverOnlineRef.current || activeRideRef.current || autoOfflineInFlightRef.current) {
        return
      }
      autoOfflineInFlightRef.current = true
      try {
        const res = await driverApi.setAvailability(false)
        updateLocalUser(res.driver)
        setAnnouncement('Moved offline because device GPS is unavailable')
        showToast(reason, 'error')
      } catch (err) {
        if (handleAuthError(err)) return
      } finally {
        autoOfflineInFlightRef.current = false
      }
    },
    [handleAuthError, showToast, updateLocalUser]
  )

  const fetchRouteForRide = useCallback(
    (focusRide: Booking | null, forceDriverLoc?: { lat: number; lng: number } | null) => {
      if (!focusRide) {
        lastRouteKeyRef.current = null
        lastRouteOriginRef.current = null
        setRoute(null)
        setRouteTarget(null)
        setRouteUnavailable(false)
        return
      }

      const rawLoc =
        forceDriverLoc !== undefined
          ? forceDriverLoc
          : driverLocRef.current?.source === 'gps' &&
              !(driverLocRef.current?.label || '').toLowerCase().includes('(simulated)')
            ? driverLocRef.current
            : null

      let origin: { lat: number; lng: number; address: string } = focusRide.pickup
      let target: { lat: number; lng: number; address: string } = focusRide.destination
      let targetKind: DriverRouteTarget = 'destination'

      if (focusRide.status === 'accepted' && rawLoc) {
        origin = { lat: rawLoc.lat, lng: rawLoc.lng, address: 'Driver GPS' }
        target = focusRide.pickup
        targetKind = 'pickup'
      } else if (focusRide.status === 'in_progress') {
        origin = rawLoc
          ? { lat: rawLoc.lat, lng: rawLoc.lng, address: 'Driver GPS' }
          : focusRide.pickup
        target = focusRide.destination
        targetKind = 'destination'
      }

      const key = `${focusRide.id}:${focusRide.status}:${targetKind}`
      const movedEnough =
        !lastRouteOriginRef.current ||
        approxMetersBetween(lastRouteOriginRef.current, origin) >= 150
      if (lastRouteKeyRef.current === key && !movedEnough) return

      lastRouteKeyRef.current = key
      lastRouteOriginRef.current = { lat: origin.lat, lng: origin.lng }
      setRouteTarget(targetKind)

      locationApi
        .route(origin, target)
        .then((res) => {
          if (lastRouteKeyRef.current !== key) return
          if (res.is_fallback || !res.coordinates || res.coordinates.length < 2) {
            setRoute(null)
            setRouteUnavailable(true)
          } else {
            setRoute(res)
            setRouteUnavailable(false)
          }
        })
        .catch(() => {
          if (lastRouteKeyRef.current !== key) return
          setRoute(null)
          setRouteUnavailable(true)
        })
    },
    []
  )

  const pushVerifiedGpsFix = useCallback(
    async (lat: number, lng: number, accuracy?: number | null, force = false): Promise<boolean> => {
      if (authExpiredRef.current) return false
      const now = Date.now()
      if (!force && now - lastGpsPushMsRef.current < 8000) return true
      lastGpsPushMsRef.current = now

      let label = `${lat.toFixed(4)}, ${lng.toFixed(4)}`
      const prevGeo = lastGeocodeRef.current
      const needReverse = force || !prevGeo || approxMetersBetween(prevGeo, { lat, lng }) >= 120
      if (!needReverse && prevGeo) {
        label = prevGeo.label
      } else {
        try {
          const rev = await locationApi.reverse(lat, lng)
          label = rev.result.short_name || rev.result.display_name || label
          lastGeocodeRef.current = { lat, lng, label }
        } catch {
          // Keep numeric coords label if reverse geocoding is temporarily unavailable
        }
      }

      try {
        const res = await driverApi.updateLocation(lat, lng, label, accuracy ?? null)
        updateLocalUser(res.driver)
        setGpsReady(true)
        setGpsState('active')
        setGpsError(null)
        if (activeRideRef.current) {
          fetchRouteForRide(activeRideRef.current, { lat, lng })
        }
        return true
      } catch (err) {
        if (handleAuthError(err)) return false
        setGpsReady(false)
        setGpsState('unavailable')
        setGpsError(
          err instanceof Error
            ? `Could not save GPS location to server: ${err.message}`
            : 'Could not save GPS location to server'
        )
        void safelyPauseOnlineOnGpsLoss('Moved offline because GPS location could not be saved.')
        return false
      }
    },
    [fetchRouteForRide, handleAuthError, safelyPauseOnlineOnGpsLoss, updateLocalUser]
  )

  const retryGps = useCallback(() => {
    setGpsError(null)
    setGpsReady(false)
    lastGpsPushMsRef.current = 0
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsState('unavailable')
      setGpsError('Browser geolocation is not supported on this device.')
      return
    }
    setGpsState('getting')
    setGpsAttempt((n) => n + 1)
  }, [])

  // Step A: On login / reload / retry, request a fresh real device GPS fix automatically.
  // Never assume permission is granted just because the driver logged in.
  useEffect(() => {
    if (authExpiredRef.current || sessionExpired || !deviceOnline) return
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsState('unavailable')
      setGpsReady(false)
      setGpsError('Location services are unavailable in this browser.')
      void safelyPauseOnlineOnGpsLoss('Moved offline because location services are unavailable.')
      return
    }

    let cancelled = false
    let permStatus: PermissionStatus | null = null

    const handleGeoError = (err: GeolocationPositionError) => {
      if (cancelled) return
      setGpsReady(false)
      if (err.code === 1) {
        setGpsState('permission_required')
        setGpsError(
          'Location permission is blocked or denied. Allow location access in your browser site settings to go online.'
        )
        void safelyPauseOnlineOnGpsLoss('Moved offline because location permission was denied.')
      } else if (err.code === 3) {
        setGpsState('unavailable')
        setGpsError('GPS request timed out. Check your device location signal and try again.')
        void safelyPauseOnlineOnGpsLoss('Moved offline because GPS timed out.')
      } else {
        setGpsState('unavailable')
        setGpsError('Device location is currently unavailable. Check GPS settings and retry.')
        void safelyPauseOnlineOnGpsLoss('Moved offline because GPS became unavailable.')
      }
    }

    const acquireInitialFix = () => {
      setGpsState('getting')
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return
          void pushVerifiedGpsFix(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, true)
        },
        handleGeoError,
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      )
    }

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          if (cancelled) return
          permStatus = status
          status.onchange = () => {
            if (cancelled) return
            if (status.state === 'denied') {
              setGpsReady(false)
              setGpsState('permission_required')
              setGpsError(
                'Location permission was revoked. Re-enable location access in browser site settings to continue receiving rides.'
              )
              void safelyPauseOnlineOnGpsLoss(
                'Moved offline because location permission was revoked.'
              )
            } else if (status.state === 'granted') {
              acquireInitialFix()
            }
          }
          if (status.state === 'denied') {
            setGpsReady(false)
            setGpsState('permission_required')
            setGpsError(
              'Location permission is blocked. Open your browser site settings, set Location to Allow, then retry.'
            )
            void safelyPauseOnlineOnGpsLoss('Moved offline because location permission is blocked.')
          } else {
            acquireInitialFix()
          }
        })
        .catch(() => {
          if (!cancelled) acquireInitialFix()
        })
    } else {
      acquireInitialFix()
    }

    return () => {
      cancelled = true
      if (permStatus) permStatus.onchange = null
    }
    // Re-runs on login/reload, retry button, or device reconnect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gpsAttempt, deviceOnline, sessionExpired])

  // Step B: Periodic throttled GPS watcher while online or serving an active ride and tab is visible.
  // Automatically stops when offline, logged out, hidden, or permission lost.
  const hasActiveRide = Boolean(activeRide)
  useEffect(() => {
    const shouldWatch =
      gpsReady &&
      gpsState === 'active' &&
      (driver.is_online || hasActiveRide) &&
      deviceOnline &&
      !sessionExpired

    if (!shouldWatch || typeof navigator === 'undefined' || !navigator.geolocation) {
      return
    }

    let watchId: number | null = null
    const startWatch = () => {
      if (document.hidden || watchId !== null) return
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          void pushVerifiedGpsFix(
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.accuracy,
            false
          )
        },
        (err) => {
          setGpsReady(false)
          if (err.code === 1) {
            setGpsState('permission_required')
            setGpsError(
              'Location permission was revoked. Re-enable location access in browser site settings.'
            )
            void safelyPauseOnlineOnGpsLoss('Moved offline because location permission was revoked.')
          } else {
            setGpsState('unavailable')
            setGpsError('Live GPS signal was lost. Retrying when you tap Retry location.')
            void safelyPauseOnlineOnGpsLoss('Moved offline because live GPS signal was lost.')
          }
          if (watchId !== null) {
            navigator.geolocation.clearWatch(watchId)
            watchId = null
          }
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
      )
    }

    const stopWatch = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId)
        watchId = null
      }
    }

    const onVisibility = () => {
      if (document.hidden) stopWatch()
      else startWatch()
    }

    startWatch()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopWatch()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [
    gpsReady,
    gpsState,
    driver.is_online,
    hasActiveRide,
    deviceOnline,
    sessionExpired,
    pushVerifiedGpsFix,
    safelyPauseOnlineOnGpsLoss,
  ])

  const refreshEarnings = useCallback(async () => {
    if (authExpiredRef.current) return
    try {
      const [earnRes, profRes] = await Promise.all([driverApi.earnings(), driverApi.profile()])
      setEarnings(earnRes)
      setEarningsError(null)
      updateLocalUser(profRes.driver)
    } catch (err) {
      if (handleAuthError(err)) return
      setEarningsError(
        err instanceof Error ? err.message : 'Unable to load earnings from the server'
      )
    }
  }, [handleAuthError, updateLocalUser])

  const refreshRides = useCallback(async () => {
    if (authExpiredRef.current) return
    try {
      const res = await driverApi.rides()
      setRides(res.rides)
      setRidesError(null)
    } catch (err) {
      if (handleAuthError(err)) return
      setRidesError(err instanceof Error ? err.message : 'Unable to load trip history')
    } finally {
      setRidesLoading(false)
    }
  }, [handleAuthError])

  const fetchRequests = useCallback(async () => {
    if (authExpiredRef.current) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    try {
      const reqRes = await driverApi.requests()
      setIncoming(reqRes.incoming_requests)
      setActiveRide(reqRes.active_ride)
      pollFailuresRef.current = 0
      setPollError(null)

      const nextIds = new Set(reqRes.incoming_requests.map((r) => r.id))
      const newCount = reqRes.incoming_requests.filter(
        (r) => !prevIncomingIdsRef.current.has(r.id)
      ).length
      if (newCount > 0) {
        const first = reqRes.incoming_requests[0]
        setAnnouncement(
          `New ride request: ${formatCurrency(first.fare_estimated, first.currency)} from ${first.pickup.address}`
        )
      }
      prevIncomingIdsRef.current = nextIds

      const nextActiveKey = reqRes.active_ride
        ? `${reqRes.active_ride.id}:${reqRes.active_ride.status}`
        : null
      if (nextActiveKey && nextActiveKey !== prevActiveStatusRef.current) {
        setAnnouncement(
          reqRes.active_ride?.status === 'in_progress'
            ? 'Ride in progress. Head to drop-off.'
            : 'Ride assigned. Head to pickup.'
        )
      }
      prevActiveStatusRef.current = nextActiveKey

      fetchRouteForRide(reqRes.active_ride || reqRes.incoming_requests[0] || null)
    } catch (err) {
      if (handleAuthError(err)) return
      pollFailuresRef.current += 1
      if (pollFailuresRef.current >= 2) {
        setPollError(
          err instanceof Error ? err.message : 'Connection lost while checking for ride requests'
        )
      }
    } finally {
      setLoading(false)
    }
  }, [fetchRouteForRide, handleAuthError])

  const refreshAll = useCallback(async () => {
    await Promise.all([fetchRequests(), refreshEarnings(), refreshRides()])
  }, [fetchRequests, refreshEarnings, refreshRides])

  useEffect(() => {
    void refreshAll()
  }, [refreshAll])

  // Poll requests every 4s only while online or on an active ride and tab visible
  useEffect(() => {
    if ((!driver.is_online && !hasActiveRide) || !deviceOnline || sessionExpired) return
    const timer = window.setInterval(() => {
      if (document.hidden) return
      void fetchRequests()
    }, 4000)
    return () => window.clearInterval(timer)
  }, [driver.is_online, hasActiveRide, deviceOnline, sessionExpired, fetchRequests])

  const toggleAvailability = useCallback(async () => {
    if (toggling) return
    const next = !driver.is_online
    if (next && (!gpsReady || gpsState !== 'active')) {
      showToast('A fresh device GPS fix is required before going online.', 'error')
      return
    }
    setToggling(true)
    try {
      const res = await driverApi.setAvailability(next)
      updateLocalUser(res.driver)
      setAnnouncement(next ? 'You are now online' : 'You are now offline')
      showToast(
        next ? 'You are online and waiting for requests' : 'You are offline',
        next ? 'success' : 'info'
      )
      await fetchRequests()
    } catch (err) {
      if (handleAuthError(err)) return
      showToast(err instanceof Error ? err.message : 'Unable to update availability', 'error')
    } finally {
      setToggling(false)
    }
  }, [driver.is_online, fetchRequests, gpsReady, gpsState, handleAuthError, showToast, toggling, updateLocalUser])

  const acceptRequest = useCallback(
    async (bookingId: string) => {
      if (busyAction !== null) return false
      setBusyBookingId(bookingId)
      setBusyAction('accept')
      try {
        const res = await rideApi.accept(bookingId)
        setCompletedSummary(null)
        setActiveRide(res.booking)
        setIncoming((prev) => prev.filter((r) => r.id !== bookingId))
        setAnnouncement('Ride accepted. Head to the pickup point.')
        showToast('Ride accepted', 'success')
        fetchRouteForRide(res.booking)
        await fetchRequests()
        return true
      } catch (err) {
        if (handleAuthError(err)) return false
        showToast(
          err instanceof Error ? err.message : 'This request is no longer available',
          'error'
        )
        await fetchRequests()
        return false
      } finally {
        setBusyBookingId(null)
        setBusyAction(null)
      }
    },
    [busyAction, fetchRequests, fetchRouteForRide, handleAuthError, showToast]
  )

  const declineRequest = useCallback(
    async (bookingId: string) => {
      if (busyAction !== null) return false
      setBusyBookingId(bookingId)
      setBusyAction('decline')
      try {
        const res = await rideApi.reject(bookingId)
        setIncoming((prev) => prev.filter((r) => r.id !== bookingId))
        setAnnouncement(res.reassigned ? 'Request declined and reassigned' : 'Request declined')
        showToast(res.reassigned ? 'Request declined and reassigned' : 'Request declined', 'info')
        await fetchRequests()
        return true
      } catch (err) {
        if (handleAuthError(err)) return false
        showToast(err instanceof Error ? err.message : 'Could not decline request', 'error')
        await fetchRequests()
        return false
      } finally {
        setBusyBookingId(null)
        setBusyAction(null)
      }
    },
    [busyAction, fetchRequests, handleAuthError, showToast]
  )

  const startActiveRide = useCallback(async () => {
    if (!activeRide || busyAction !== null) return false
    setBusyBookingId(activeRide.id)
    setBusyAction('start')
    try {
      const res = await rideApi.start(activeRide.id)
      setActiveRide(res.booking)
      setAnnouncement('Ride started. Head to the drop location.')
      showToast('Ride started', 'success')
      fetchRouteForRide(res.booking)
      return true
    } catch (err) {
      if (handleAuthError(err)) return false
      showToast(err instanceof Error ? err.message : 'Could not start ride', 'error')
      await fetchRequests()
      return false
    } finally {
      setBusyBookingId(null)
      setBusyAction(null)
    }
  }, [activeRide, busyAction, fetchRequests, fetchRouteForRide, handleAuthError, showToast])

  const completeActiveRide = useCallback(async () => {
    if (!activeRide || busyAction !== null) return false
    setBusyBookingId(activeRide.id)
    setBusyAction('complete')
    try {
      const res = await rideApi.complete(activeRide.id)
      setCompletedSummary(res.booking)
      setActiveRide(null)
      setRoute(null)
      setRouteTarget(null)
      setRouteUnavailable(false)
      lastRouteKeyRef.current = null
      lastRouteOriginRef.current = null
      const fare = formatCurrency(
        res.booking.fare_final ?? res.booking.fare_estimated,
        res.booking.currency
      )
      setAnnouncement(`Ride completed. Gross fare ${fare}.`)
      showToast(`Ride completed (${fare})`, 'success')
      await refreshAll()
      return true
    } catch (err) {
      if (handleAuthError(err)) return false
      showToast(err instanceof Error ? err.message : 'Could not complete ride', 'error')
      await fetchRequests()
      return false
    } finally {
      setBusyBookingId(null)
      setBusyAction(null)
    }
  }, [activeRide, busyAction, fetchRequests, handleAuthError, refreshAll, showToast])

  const cancelActiveRide = useCallback(
    async (reason = 'Cancelled by driver') => {
      if (!activeRide || busyAction !== null) return false
      setBusyBookingId(activeRide.id)
      setBusyAction('cancel')
      try {
        await rideApi.cancel(activeRide.id, reason)
        setActiveRide(null)
        setRoute(null)
        setRouteTarget(null)
        setRouteUnavailable(false)
        lastRouteKeyRef.current = null
        lastRouteOriginRef.current = null
        setAnnouncement('Ride cancelled')
        showToast('Ride cancelled', 'info')
        await refreshAll()
        return true
      } catch (err) {
        if (handleAuthError(err)) return false
        showToast(err instanceof Error ? err.message : 'Could not cancel ride', 'error')
        await fetchRequests()
        return false
      } finally {
        setBusyBookingId(null)
        setBusyAction(null)
      }
    },
    [activeRide, busyAction, fetchRequests, handleAuthError, refreshAll, showToast]
  )

  const todaySummary = useMemo<TodaySummary | null>(() => {
    if (ridesLoading || ridesError) return null
    const completedToday = rides.filter(
      (r) => r.status === 'completed' && isTodayKolkata(r.completed_at || r.updated_at)
    )
    const grossFares = completedToday.reduce(
      (acc, r) => acc + (r.fare_final ?? r.fare_estimated ?? 0),
      0
    )
    return {
      grossFares,
      completedCount: completedToday.length,
      cappedAtFifty: rides.length >= 50,
    }
  }, [rides, ridesError, ridesLoading])

  const connectionStatus: DriverConnectionStatus = !deviceOnline
    ? 'device_offline'
    : pollError
      ? 'reconnecting'
      : activeRide
        ? 'on_ride'
        : driver.is_online
          ? 'online'
          : 'offline'

  return (
    <DriverContext.Provider
      value={{
        driver,
        incoming,
        activeRide,
        completedSummary,
        dismissCompletionSummary: () => setCompletedSummary(null),
        earnings,
        earningsError,
        rides,
        ridesError,
        ridesLoading,
        todaySummary,
        route,
        routeTarget,
        routeUnavailable,
        gpsState,
        gpsReady,
        gpsError,
        gpsVerifiedLocation,
        loading,
        toggling,
        busyBookingId,
        busyAction,
        pollError,
        sessionExpired,
        deviceOnline,
        connectionStatus,
        announcement,
        refreshAll,
        refreshEarnings,
        refreshRides,
        toggleAvailability,
        retryGps,
        acceptRequest,
        declineRequest,
        startActiveRide,
        completeActiveRide,
        cancelActiveRide,
      }}
    >
      {children}
    </DriverContext.Provider>
  )
}

export function useDriver() {
  const ctx = useContext(DriverContext)
  if (!ctx) throw new Error('useDriver must be used inside DriverProvider')
  return ctx
}
