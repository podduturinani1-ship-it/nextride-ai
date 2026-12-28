import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Car, Loader2, RefreshCw } from 'lucide-react'
import { UnifiedBookingPanel } from '../components/booking/UnifiedBookingPanel'
import { ActiveRideCard } from '../components/booking/ActiveRideCard'
import { ActiveJourneyTracker } from '../components/metro/ActiveJourneyTracker'
import { ActiveTwoStageTracker } from '../components/twoStage/ActiveTwoStageTracker'
import { LocationSelectionMap } from '../components/map/LocationSelectionMap'
import { PassengerAppShell } from '../components/layout/PassengerAppShell'
import { RideMap } from '../components/map/RideMap'
import { Button } from '../components/common/Button'
import { EmptyState, StatusBanner } from '../components/common/Feedback'
import { useAuth } from '../context/AuthContext'
import { usePassengerActiveRide } from '../context/PassengerActiveRideContext'
import { useToast } from '../context/ToastContext'
import { locationApi } from '../services/locationApi'
import { metroApi } from '../services/metroApi'
import { twoStageApi } from '../services/twoStageApi'
import { passengerApi, rideApi } from '../services/rideApi'
import {
  consumePendingBooking,
  type PendingBookingDraft,
  type UnifiedJourneyMode,
} from '../utils/pendingBooking'
import {
  HYDERABAD_CENTER,
  SERVICE_AREA_MESSAGE,
  isInHyderabadServiceArea,
} from '../utils/serviceArea'
import type {
  Booking,
  LocationPoint,
  NearbyDriversResponse,
  RideCategoryId,
  RouteInfo,
} from '../types'
import type { Journey, MetroPlanOption } from '../types/metro'
import type { TwoStageJourney, TwoStagePlanOption } from '../types/twoStage'

export function PassengerDashboard() {
  const { user } = useAuth()
  const {
    setActiveRide: setCtxActiveRide,
    setActiveJourney: setCtxActiveJourney,
    setActiveTwoStage: setCtxActiveTwoStage,
  } = usePassengerActiveRide()
  const { showToast } = useToast()
  const location = useLocation()
  const navigate = useNavigate()
  const { bookingId: routeBookingId } = useParams<{ bookingId?: string }>()
  const [searchParams] = useSearchParams()
  const isActiveRoute = location.pathname.startsWith('/ride/active')

  const requestedMode: UnifiedJourneyMode =
    searchParams.get('mode') === 'metro'
      ? 'metro'
      : searchParams.get('mode') === 'two_stage'
        ? 'two_stage'
        : 'direct'

  const paramCategory = searchParams.get('category')
  const requestedCategory: RideCategoryId =
    paramCategory === 'bike' ||
    paramCategory === 'auto' ||
    paramCategory === 'economy' ||
    paramCategory === 'premium'
      ? paramCategory
      : 'economy'

  const [pickup, setPickup] = useState<LocationPoint | null>(null)
  const [destination, setDestination] = useState<LocationPoint | null>(null)
  const [currentGps, setCurrentGps] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null)
  const [mapPickerTarget, setMapPickerTarget] = useState<'pickup' | 'destination' | null>(null)
  const [route, setRoute] = useState<RouteInfo | null>(null)
  const [metroPlan, setMetroPlan] = useState<MetroPlanOption | null>(null)
  const [twoStagePlan, setTwoStagePlan] = useState<TwoStagePlanOption | null>(null)
  const [activeField, setActiveField] = useState<'pickup' | 'destination'>('pickup')
  const [restoredCategory, setRestoredCategory] = useState<RideCategoryId>(requestedCategory)
  const [restoredMode, setRestoredMode] = useState<UnifiedJourneyMode>(requestedMode)
  const [autoLoadOptions, setAutoLoadOptions] = useState(false)

  const [activeRide, setActiveRide] = useState<Booking | null>(null)
  const [activeJourney, setActiveJourney] = useState<Journey | null>(null)
  const [activeTwoStage, setActiveTwoStage] = useState<TwoStageJourney | null>(null)
  const [nearbyInfo, setNearbyInfo] = useState<NearbyDriversResponse | null>(null)
  const [loadingRide, setLoadingRide] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [journeyBusy, setJourneyBusy] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [pollError, setPollError] = useState<string | null>(null)

  const lastRouteRideIdRef = useRef<string | null>(null)
  const lastRouteOriginRef = useRef<{ lat: number; lng: number } | null>(null)
  const lastStatusRef = useRef<string | null>(null)
  const lastJourneyStatusRef = useRef<string | null>(null)
  const lastTwoStageStatusRef = useRef<string | null>(null)
  const didRestoreRef = useRef(false)
  const pollFailuresRef = useRef(0)
  const cancellingRef = useRef(false)

  // Keep global banner context synchronized with local tracker state
  useEffect(() => {
    setCtxActiveRide(activeRide)
  }, [activeRide, setCtxActiveRide])

  useEffect(() => {
    setCtxActiveJourney(activeJourney)
  }, [activeJourney, setCtxActiveJourney])

  useEffect(() => {
    setCtxActiveTwoStage(activeTwoStage)
  }, [activeTwoStage, setCtxActiveTwoStage])

  // Restore guest draft booking or HomePage handoff (once)
  useEffect(() => {
    if (didRestoreRef.current) return
    didRestoreRef.current = true
    const stateDraft = (location.state as { pendingBooking?: PendingBookingDraft } | null)
      ?.pendingBooking
    const storageDraft = consumePendingBooking()
    const draft = stateDraft || storageDraft
    if (draft) {
      if (draft.pickup) setPickup(draft.pickup)
      if (draft.destination) setDestination(draft.destination)
      setRestoredCategory(draft.category || requestedCategory)
      setRestoredMode(draft.journeyMode || requestedMode)
      if (draft.pickup && draft.destination) setAutoLoadOptions(true)
    }
  }, [location.state, requestedMode, requestedCategory])

  const updateActiveDirectRoute = useCallback((bk: Booking) => {
    if (bk.status === 'completed' || bk.status === 'cancelled') {
      lastRouteRideIdRef.current = null
      lastRouteOriginRef.current = null
      setRoute(null)
      return
    }
    const dLoc =
      bk.driver?.location_status === 'live_gps' ? bk.driver?.current_location || null : null
    const origin =
      (bk.status === 'accepted' || bk.status === 'in_progress') && dLoc
        ? { lat: dLoc.lat, lng: dLoc.lng, address: 'Driver location' }
        : bk.pickup
    const target = bk.status === 'accepted' && dLoc ? bk.pickup : bk.destination
    const key = `${bk.id}:${bk.status}:${dLoc ? 'drv' : 'pk'}`

    const movedEnough =
      !lastRouteOriginRef.current ||
      Math.hypot(
        (origin.lat - lastRouteOriginRef.current.lat) * 111000,
        (origin.lng - lastRouteOriginRef.current.lng) * 106000
      ) >= 150

    if (lastRouteRideIdRef.current === key && !movedEnough) return
    lastRouteRideIdRef.current = key
    lastRouteOriginRef.current = { lat: origin.lat, lng: origin.lng }
    locationApi
      .route(origin, target)
      .then((r) => {
        if (lastRouteRideIdRef.current !== key) return
        setRoute(r.is_fallback ? null : r)
      })
      .catch(() => {
        if (lastRouteRideIdRef.current !== key) return
        setRoute(null)
      })
  }, [])

  const loadActiveState = useCallback(async (showSpinner = false) => {
    if (!user || user.role !== 'passenger') return
    if (showSpinner) setLoadingRide(true)
    try {
      // If navigated directly to /ride/active/:bookingId, fetch that specific booking (ownership enforced server-side)
      if (routeBookingId) {
        try {
          const bkRes = await rideApi.getById(routeBookingId)
          setActiveRide(bkRes.booking)
          setActiveJourney(null)
          setActiveTwoStage(null)
          lastStatusRef.current = bkRes.booking.status
          setPickup(bkRes.booking.pickup)
          setDestination(bkRes.booking.destination)
          updateActiveDirectRoute(bkRes.booking)
          setPollError(null)
          return
        } catch (err) {
          setPollError(
            err instanceof Error ? err.message : 'Unable to load the requested booking.'
          )
        }
      }

      const [rideRes, journeyRes, tsRes] = await Promise.all([
        passengerApi.rides(),
        metroApi.listJourneys(),
        twoStageApi.listJourneys(),
      ])

      if (tsRes.active_journey) {
        setActiveTwoStage(tsRes.active_journey)
        lastTwoStageStatusRef.current = tsRes.active_journey.status
        setPickup(tsRes.active_journey.pickup)
        setDestination(tsRes.active_journey.destination)
        setTwoStagePlan(tsRes.active_journey.plan)
      } else if (journeyRes.active_journey) {
        setActiveJourney(journeyRes.active_journey)
        lastJourneyStatusRef.current = journeyRes.active_journey.status
        setPickup(journeyRes.active_journey.pickup)
        setDestination(journeyRes.active_journey.destination)
        setMetroPlan(journeyRes.active_journey.plan)
      } else if (rideRes.active_ride) {
        setActiveRide(rideRes.active_ride)
        lastStatusRef.current = rideRes.active_ride.status
        setPickup(rideRes.active_ride.pickup)
        setDestination(rideRes.active_ride.destination)
        updateActiveDirectRoute(rideRes.active_ride)
      } else {
        lastRouteRideIdRef.current = null
        lastRouteOriginRef.current = null
        setRoute(null)
        setMetroPlan(null)
        setTwoStagePlan(null)
      }
      setPollError(null)
    } catch {
      // Quiet on initial mount
    } finally {
      if (showSpinner) setLoadingRide(false)
    }
  }, [user, routeBookingId, updateActiveDirectRoute])

  useEffect(() => {
    // Hydrate immediately from router state after booking to avoid a flash
    const navState = location.state as {
      activeRide?: Booking
      activeJourney?: Journey
      activeTwoStage?: TwoStageJourney
    } | null
    if (navState?.activeRide) {
      setActiveRide(navState.activeRide)
      lastStatusRef.current = navState.activeRide.status
      setPickup(navState.activeRide.pickup)
      setDestination(navState.activeRide.destination)
      updateActiveDirectRoute(navState.activeRide)
    } else if (navState?.activeJourney) {
      setActiveJourney(navState.activeJourney)
      lastJourneyStatusRef.current = navState.activeJourney.status
      setPickup(navState.activeJourney.pickup)
      setDestination(navState.activeJourney.destination)
      setMetroPlan(navState.activeJourney.plan)
    } else if (navState?.activeTwoStage) {
      setActiveTwoStage(navState.activeTwoStage)
      lastTwoStageStatusRef.current = navState.activeTwoStage.status
      setPickup(navState.activeTwoStage.pickup)
      setDestination(navState.activeTwoStage.destination)
      setTwoStagePlan(navState.activeTwoStage.plan)
    }
    void loadActiveState(!(navState?.activeRide || navState?.activeJourney || navState?.activeTwoStage))
  }, [loadActiveState, location.state, updateActiveDirectRoute])

  // Poll verified live-GPS nearby drivers ONLY while searching for a direct ride driver
  const activePickupLat = activeRide?.pickup.lat
  const activePickupLng = activeRide?.pickup.lng
  const activeRideCat = activeRide?.category
  useEffect(() => {
    if (!user || user.role !== 'passenger') {
      setNearbyInfo(null)
      return
    }
    if (activeJourney || activeTwoStage) {
      setNearbyInfo(null)
      return
    }
    if (
      !activeRide ||
      (activeRide.status !== 'requested' && activeRide.status !== 'assigned') ||
      activePickupLat === undefined ||
      activePickupLng === undefined
    ) {
      setNearbyInfo(null)
      return
    }

    let cancelled = false
    const fetchNearby = async () => {
      if (document.hidden) return
      try {
        const res = await passengerApi.nearbyDrivers(
          activePickupLat,
          activePickupLng,
          activeRideCat,
          10
        )
        if (!cancelled) setNearbyInfo(res)
      } catch {
        // Keep last known counts silently
      }
    }
    void fetchNearby()
    const timer = window.setInterval(fetchNearby, 8000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [user, activeJourney, activeTwoStage, activeRide?.id, activeRide?.status, activePickupLat, activePickupLng, activeRideCat])

  // Poll direct ride status every 4s
  const activeRideId = activeRide?.id
  const activeRideStatus = activeRide?.status
  useEffect(() => {
    if (!user || user.role !== 'passenger') return
    if (activeJourney || activeTwoStage) return
    if (!activeRideId || !activeRideStatus) return
    if (activeRideStatus === 'completed' || activeRideStatus === 'cancelled') return

    let cancelled = false
    const timer = window.setInterval(async () => {
      if (document.hidden) return
      try {
        const res = await rideApi.getById(activeRideId)
        if (cancelled) return
        pollFailuresRef.current = 0
        setPollError(null)
        const nextStatus = res.booking.status
        if (lastStatusRef.current && lastStatusRef.current !== nextStatus) {
          showToast(`Ride status updated: ${nextStatus.replace('_', ' ')}`, 'info')
        }
        lastStatusRef.current = nextStatus
        setActiveRide(res.booking)
        updateActiveDirectRoute(res.booking)
      } catch (err) {
        if (cancelled) return
        pollFailuresRef.current += 1
        if (pollFailuresRef.current >= 2) {
          setPollError(
            err instanceof Error
              ? `Connection interrupted: ${err.message}`
              : 'Unable to refresh live ride status. Retrying…'
          )
        }
      }
    }, 4000)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [user, activeJourney, activeTwoStage, activeRideId, activeRideStatus, showToast, updateActiveDirectRoute])

  // Poll metro journey status every 4s
  const activeJourneyId = activeJourney?.id
  const activeJourneyStatus = activeJourney?.status
  useEffect(() => {
    if (!user || user.role !== 'passenger') return
    if (!activeJourneyId || !activeJourneyStatus) return
    if (activeJourneyStatus === 'completed' || activeJourneyStatus === 'cancelled') return

    let cancelled = false
    const timer = window.setInterval(async () => {
      if (document.hidden) return
      try {
        const res = await metroApi.getJourney(activeJourneyId)
        if (cancelled) return
        pollFailuresRef.current = 0
        setPollError(null)
        const next = res.journey.status
        if (lastJourneyStatusRef.current && lastJourneyStatusRef.current !== next) {
          showToast(`Journey updated: ${next.replace(/_/g, ' ')}`, 'info')
        }
        lastJourneyStatusRef.current = next
        setActiveJourney(res.journey)
      } catch (err) {
        if (cancelled) return
        pollFailuresRef.current += 1
        if (pollFailuresRef.current >= 2) {
          setPollError(
            err instanceof Error
              ? `Connection interrupted: ${err.message}`
              : 'Unable to refresh journey status. Retrying…'
          )
        }
      }
    }, 4000)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [user, activeJourneyId, activeJourneyStatus, showToast])

  // Poll two-stage journey status every 4s
  const activeTsId = activeTwoStage?.id
  const activeTsStatus = activeTwoStage?.status
  useEffect(() => {
    if (!user || user.role !== 'passenger') return
    if (!activeTsId || !activeTsStatus) return
    if (
      activeTsStatus === 'completed' ||
      activeTsStatus === 'cancelled' ||
      activeTsStatus === 'allocation_failed'
    ) {
      return
    }

    let cancelled = false
    const timer = window.setInterval(async () => {
      if (document.hidden) return
      try {
        const res = await twoStageApi.getJourney(activeTsId)
        if (cancelled) return
        pollFailuresRef.current = 0
        setPollError(null)
        const next = res.journey.status
        if (lastTwoStageStatusRef.current && lastTwoStageStatusRef.current !== next) {
          showToast(`Two-Stage updated: ${next.replace(/_/g, ' ')}`, 'info')
        }
        lastTwoStageStatusRef.current = next
        setActiveTwoStage(res.journey)
      } catch (err) {
        if (cancelled) return
        pollFailuresRef.current += 1
        if (pollFailuresRef.current >= 2) {
          setPollError(
            err instanceof Error
              ? `Connection interrupted: ${err.message}`
              : 'Unable to refresh Two-Stage status. Retrying…'
          )
        }
      }
    }, 4000)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [user, activeTsId, activeTsStatus, showToast])

  const handleManualRefresh = async () => {
    setRefreshing(true)
    try {
      if (activeTwoStage) {
        const res = await twoStageApi.getJourney(activeTwoStage.id)
        setActiveTwoStage(res.journey)
      } else if (activeJourney) {
        const res = await metroApi.getJourney(activeJourney.id)
        setActiveJourney(res.journey)
      } else if (activeRide) {
        const res = await rideApi.getById(activeRide.id)
        setActiveRide(res.booking)
      }
      setPollError(null)
      pollFailuresRef.current = 0
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to refresh status.', 'error')
    } finally {
      setRefreshing(false)
    }
  }

  const handleCancelRide = async () => {
    if (!activeRide || cancellingRef.current) return
    cancellingRef.current = true
    setCancelling(true)
    try {
      const res = await rideApi.cancel(activeRide.id, 'Cancelled by passenger')
      lastStatusRef.current = res.booking.status
      setActiveRide(res.booking)
      setNearbyInfo(null)
      showToast('Ride cancelled.', 'info')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to cancel ride.', 'error')
    } finally {
      cancellingRef.current = false
      setCancelling(false)
    }
  }

  const handleJourneyAction = async (
    actionKey: string,
    fn: () => Promise<{ journey: Journey }>,
    msg?: string
  ) => {
    setJourneyBusy(actionKey)
    try {
      const res = await fn()
      lastJourneyStatusRef.current = res.journey.status
      setActiveJourney(res.journey)
      if (msg) showToast(msg, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Journey action failed.', 'error')
    } finally {
      setJourneyBusy(null)
    }
  }

  const handleTwoStageAction = async (
    actionKey: string,
    fn: () => Promise<{ journey: TwoStageJourney }>,
    msg?: string
  ) => {
    setJourneyBusy(actionKey)
    try {
      const res = await fn()
      lastTwoStageStatusRef.current = res.journey.status
      setActiveTwoStage(res.journey)
      if (msg) showToast(msg, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Two-Stage action failed.', 'error')
    } finally {
      setJourneyBusy(null)
    }
  }

  const handleBookAnother = () => {
    setActiveRide(null)
    setActiveJourney(null)
    setActiveTwoStage(null)
    setNearbyInfo(null)
    lastRouteRideIdRef.current = null
    lastRouteOriginRef.current = null
    lastStatusRef.current = null
    lastJourneyStatusRef.current = null
    lastTwoStageStatusRef.current = null
    setPickup(null)
    setDestination(null)
    setRoute(null)
    setMetroPlan(null)
    setTwoStagePlan(null)
    setAutoLoadOptions(false)
    setPollError(null)
    setActiveField('pickup')
    if (isActiveRoute) {
      navigate('/ride', { replace: true })
    }
  }

  const hasActiveFlow = Boolean(
    (activeRide && activeRide.status !== 'completed' && activeRide.status !== 'cancelled') ||
      (activeJourney &&
        activeJourney.status !== 'completed' &&
        activeJourney.status !== 'cancelled') ||
      (activeTwoStage &&
        activeTwoStage.status !== 'completed' &&
        activeTwoStage.status !== 'cancelled' &&
        activeTwoStage.status !== 'allocation_failed')
  )

  const handleMapClick = async (lat: number, lng: number) => {
    if (hasActiveFlow) return
    if (!isInHyderabadServiceArea(lat, lng)) {
      showToast(SERVICE_AREA_MESSAGE, 'info')
      return
    }
    try {
      const res = await locationApi.reverse(lat, lng)
      const readable = res.result.short_name || res.result.display_name
      if (!readable) {
        showToast('Please select a named street or landmark inside Hyderabad.', 'info')
        return
      }
      const loc: LocationPoint = { address: readable, lat, lng }
      if (activeField === 'pickup') {
        setPickup(loc)
        setActiveField('destination')
      } else {
        setDestination(loc)
      }
      setRoute(null)
      setMetroPlan(null)
      setTwoStagePlan(null)
    } catch {
      showToast('Could not identify that location. Please search by address.', 'error')
    }
  }

  // Show ONLY the currently active leg's VERIFIED LIVE GPS driver coordinates on the map.
  // Never plot simulated seed locations as real moving cars, never show after completion/cancellation,
  // and never attribute a Stage 1 or first-mile driver to the Metro or Stage 2 segment.
  const isVerifiedLiveDriverLoc = (
    loc?: { lat?: number; lng?: number; source?: string; label?: string } | null
  ) => {
    if (!loc || loc.lat == null || loc.lng == null) return false
    if (loc.source !== 'gps') return false
    if ((loc.label || '').toLowerCase().includes('(simulated)')) return false
    return true
  }

  const activeDriverLoc = (() => {
    if (activeTwoStage) {
      const st = activeTwoStage.status
      if (st === 'completed' || st === 'cancelled' || st === 'allocation_failed') return null
      const loc =
        st === 'first_stage_completed' ||
        st === 'at_intermediate_point' ||
        st === 'second_stage_ready' ||
        st === 'second_stage_in_progress'
          ? activeTwoStage.stage_2_booking?.driver?.current_location
          : activeTwoStage.stage_1_booking?.driver?.current_location
      return isVerifiedLiveDriverLoc(loc) ? loc! : null
    }
    if (activeJourney) {
      const st = activeJourney.status
      const loc =
        st === 'last_mile_assigned' || st === 'last_mile_in_progress'
          ? activeJourney.last_mile_booking?.driver?.current_location
          : st === 'first_mile_assigned' || st === 'first_mile_in_progress'
            ? activeJourney.first_mile_booking?.driver?.current_location
            : null
      return isVerifiedLiveDriverLoc(loc) ? loc! : null
    }
    if (
      activeRide &&
      (activeRide.status === 'assigned' ||
        activeRide.status === 'accepted' ||
        activeRide.status === 'in_progress')
    ) {
      const loc = activeRide.driver?.current_location
      return isVerifiedLiveDriverLoc(loc) ? loc! : null
    }
    return null
  })()

  return (
    <PassengerAppShell>
      {mapPickerTarget && (
        <LocationSelectionMap
          target={mapPickerTarget}
          initialPoint={mapPickerTarget === 'pickup' ? pickup : destination}
          currentLocation={currentGps}
          onCancel={() => setMapPickerTarget(null)}
          onConfirm={(point) => {
            if (mapPickerTarget === 'pickup') {
              setPickup(point)
              setActiveField('destination')
            } else {
              setDestination(point)
            }
            setRoute(null)
            setMetroPlan(null)
            setTwoStagePlan(null)
            setMapPickerTarget(null)
          }}
        />
      )}

      <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 md:pt-8 lg:px-8">
        {pollError && (
          <StatusBanner variant="warning" className="mb-4">
            {pollError}
          </StatusBanner>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
          <div className={`min-w-0 space-y-4 lg:col-span-5 ${hasActiveFlow || isActiveRoute ? 'order-2 lg:order-1' : ''}`}>
            {loadingRide ? (
              <div className="flex h-72 items-center justify-center rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)]">
                <Loader2 className="h-5 w-5 animate-spin text-[var(--nr-muted)]" strokeWidth={1.5} />
              </div>
            ) : activeTwoStage ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--nr-secondary)]">Live updates</span>
                  <button
                    type="button"
                    onClick={handleManualRefresh}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-[var(--nr-secondary)] transition hover:bg-[var(--nr-card)]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>
                <ActiveTwoStageTracker
                  journey={activeTwoStage}
                  busy={journeyBusy}
                  onRetrySecondStage={() =>
                    handleTwoStageAction(
                      'retry_s2',
                      () => twoStageApi.retrySecondStage(activeTwoStage.id),
                      'Checked for replacement driver.'
                    )
                  }
                  onMarkAtIntermediate={() =>
                    handleTwoStageAction(
                      'at_hub',
                      () => twoStageApi.markAtIntermediate(activeTwoStage.id),
                      'Confirmed waiting at transfer hub.'
                    )
                  }
                  onCancel={() =>
                    handleTwoStageAction(
                      'cancel',
                      () => twoStageApi.cancelJourney(activeTwoStage.id, 'Cancelled by passenger'),
                      'Journey cancelled.'
                    )
                  }
                  onPlanAnother={handleBookAnother}
                />
              </>
            ) : activeJourney ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--nr-secondary)]">Live updates</span>
                  <button
                    type="button"
                    onClick={handleManualRefresh}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-[var(--nr-secondary)] transition hover:bg-[var(--nr-card)]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>
                <ActiveJourneyTracker
                  journey={activeJourney}
                  busy={journeyBusy}
                  onStartMetro={() =>
                    handleJourneyAction(
                      'start_metro',
                      () => metroApi.startMetro(activeJourney.id),
                      'Metro leg started.'
                    )
                  }
                  onShareLocation={(lat, lng) =>
                    handleJourneyAction(
                      'gps',
                      () => metroApi.shareLocation(activeJourney.id, lat, lng),
                      'Location updated for arrival estimate.'
                    )
                  }
                  onConfirmArrived={() =>
                    handleJourneyAction(
                      'arrived',
                      () => metroApi.confirmArrivedStation(activeJourney.id),
                      'Station arrival confirmed.'
                    )
                  }
                  onRequestLastMile={() =>
                    handleJourneyAction(
                      'last_mile',
                      () => metroApi.requestLastMile(activeJourney.id),
                      'Last-mile request submitted.'
                    )
                  }
                  onCancel={() =>
                    handleJourneyAction(
                      'cancel',
                      () => metroApi.cancelJourney(activeJourney.id, 'Cancelled by passenger'),
                      'Journey cancelled.'
                    )
                  }
                  onPlanAnother={handleBookAnother}
                />
              </>
            ) : activeRide ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--nr-secondary)]">Live updates</span>
                  <button
                    type="button"
                    onClick={handleManualRefresh}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-[var(--nr-secondary)] transition hover:bg-[var(--nr-card)]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>
                <ActiveRideCard
                  booking={activeRide}
                  liveRoute={route && !route.is_fallback ? route : null}
                  nearbyInfo={nearbyInfo}
                  onCancel={handleCancelRide}
                  cancelling={cancelling}
                  onBookAnother={handleBookAnother}
                />
              </>
            ) : isActiveRoute ? (
              <EmptyState
                icon={<Car className="h-5 w-5" strokeWidth={1.5} />}
                title="No active ride"
                description="You don't have an active ride right now. Plan a new trip or check your past trips in Activity."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Link to="/ride">
                      <Button>Plan a ride</Button>
                    </Link>
                    <Link to="/activity">
                      <Button variant="secondary">View Activity</Button>
                    </Link>
                  </div>
                }
              />
            ) : (
              <UnifiedBookingPanel
                pickup={pickup}
                destination={destination}
                onPickupChange={(loc) => {
                  setPickup(loc)
                  setRoute(null)
                  setMetroPlan(null)
                  setTwoStagePlan(null)
                }}
                onDestinationChange={(loc) => {
                  setDestination(loc)
                  setRoute(null)
                  setMetroPlan(null)
                  setTwoStagePlan(null)
                }}
                onCurrentGpsChange={setCurrentGps}
                onPreviewRouteChange={({ route: r, metroPlan: m, twoStagePlan: t }) => {
                  setRoute(r)
                  setMetroPlan(m)
                  setTwoStagePlan(t)
                }}
                activeField={activeField}
                onActiveFieldChange={setActiveField}
                onOpenMapPicker={(target) => setMapPickerTarget(target)}
                onDirectBooked={(bk) => {
                  lastStatusRef.current = bk.status
                  setActiveRide(bk)
                  updateActiveDirectRoute(bk)
                  setAutoLoadOptions(false)
                  navigate(`/ride/active/${bk.id}`, {
                    replace: true,
                    state: { activeRide: bk },
                  })
                }}
                onMetroBooked={(jrn) => {
                  lastJourneyStatusRef.current = jrn.status
                  setActiveJourney(jrn)
                  setMetroPlan(jrn.plan)
                  navigate('/ride/active', {
                    replace: true,
                    state: { activeJourney: jrn },
                  })
                }}
                onTwoStageBooked={(jrn) => {
                  lastTwoStageStatusRef.current = jrn.status
                  setActiveTwoStage(jrn)
                  setTwoStagePlan(jrn.plan)
                  navigate('/ride/active', {
                    replace: true,
                    state: { activeTwoStage: jrn },
                  })
                }}
                initialJourneyMode={restoredMode}
                initialCategory={restoredCategory}
                autoLoadOptions={autoLoadOptions}
              />
            )}
          </div>

          <div className={`min-w-0 lg:col-span-7 ${hasActiveFlow || isActiveRoute ? 'order-1 lg:order-2' : ''}`}>
            <RideMap
              pickup={
                activeTwoStage
                  ? activeTwoStage.pickup
                  : activeJourney
                    ? activeJourney.pickup
                    : activeRide
                      ? activeRide.pickup
                      : pickup
              }
              destination={
                activeTwoStage
                  ? activeTwoStage.destination
                  : activeJourney
                    ? activeJourney.destination
                    : activeRide
                      ? activeRide.destination
                      : destination
              }
              currentLocation={currentGps}
              driverLocation={activeDriverLoc}
              nearbyDrivers={
                activeRide &&
                (activeRide.status === 'requested' || activeRide.status === 'assigned')
                  ? nearbyInfo?.drivers
                  : undefined
              }
              routeCoordinates={
                metroPlan || twoStagePlan
                  ? undefined
                  : route && !route.is_fallback
                    ? route.coordinates
                    : undefined
              }
              isFallbackRoute={false}
              metroPlan={twoStagePlan ? null : metroPlan}
              twoStagePlan={twoStagePlan}
              onMapClick={hasActiveFlow ? undefined : handleMapClick}
              clickHint={hasActiveFlow ? null : 'Hyderabad service area'}
              defaultCenter={HYDERABAD_CENTER}
              defaultZoom={13}
              className="h-[300px] w-full sm:h-[380px] lg:h-[calc(100vh-140px)] lg:min-h-[520px] lg:max-h-[680px]"
            />
          </div>
        </div>
      </div>
    </PassengerAppShell>
  )
}
