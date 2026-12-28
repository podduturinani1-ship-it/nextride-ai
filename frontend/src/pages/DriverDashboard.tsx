import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CheckCircle2,
  KeyRound,
  MapPin,
  Package,
  Power,
  RefreshCw,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useDriver, type DriverGpsState } from '../context/DriverContext'
import { useToast } from '../context/ToastContext'
import { parcelApi, type ParcelRecord } from '../services/parcelApi'
import {
  describeDriverLocation,
  formatCategoryLabel,
  formatCurrency,
  formatDistance,
  formatDuration,
  getLegContext,
} from '../utils/format'
import { RideMap } from '../components/map/RideMap'
import { IncomingRequestCard } from '../components/driver/IncomingRequestCard'
import { ActiveTripCard } from '../components/driver/ActiveTripCard'
import { Button } from '../components/common/Button'
import { EmptyState, StatusBanner } from '../components/common/Feedback'

function GpsStatusIndicator({ state }: { state: DriverGpsState }) {
  const meta =
    state === 'active'
      ? { label: 'GPS active', dot: 'bg-[#4cc38a]', text: 'text-[var(--nr-positive-text)]' }
      : state === 'getting'
        ? { label: 'Getting location', dot: 'bg-[#a1a1a6]', text: 'text-[var(--nr-secondary)]' }
        : state === 'permission_required'
          ? { label: 'Permission required', dot: 'bg-[#e5a93b]', text: 'text-[var(--nr-warning-text)]' }
          : { label: 'GPS unavailable', dot: 'bg-[#e5484d]', text: 'text-[var(--nr-negative-text)]' }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
      {meta.label}
    </span>
  )
}

export function DriverDashboard() {
  const { health } = useAuth()
  const { showToast } = useToast()
  const [incomingParcels, setIncomingParcels] = useState<ParcelRecord[]>([])
  const [activeParcel, setActiveParcel] = useState<ParcelRecord | null>(null)
  const [parcelBusy, setParcelBusy] = useState<string | null>(null)
  const [deliveryOtp, setDeliveryOtp] = useState('')
  const [otpError, setOtpError] = useState<string | null>(null)

  const loadDriverParcels = useCallback(async () => {
    try {
      const res = await parcelApi.listDriver()
      setIncomingParcels(res.incoming_parcels)
      setActiveParcel(res.active_parcel)
    } catch {
      // Quiet poll error
    }
  }, [])

  useEffect(() => {
    void loadDriverParcels()
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadDriverParcels()
    }, 6000)
    return () => window.clearInterval(timer)
  }, [loadDriverParcels])

  const handleParcelAction = async (
    id: string,
    action: 'accept' | 'decline' | 'pickup' | 'transit' | 'deliver'
  ) => {
    setParcelBusy(`${id}:${action}`)
    setOtpError(null)
    try {
      if (action === 'accept') {
        await parcelApi.accept(id)
        showToast('Parcel request accepted.', 'success')
      } else if (action === 'decline') {
        await parcelApi.decline(id)
        showToast('Parcel request declined.', 'info')
      } else if (action === 'pickup') {
        await parcelApi.pickup(id)
        showToast('Parcel pickup confirmed.', 'success')
      } else if (action === 'transit') {
        await parcelApi.inTransit(id)
        showToast('Parcel marked in transit.', 'info')
      } else if (action === 'deliver') {
        await parcelApi.deliver(id, deliveryOtp.trim())
        setDeliveryOtp('')
        showToast('Delivery completed with OTP verification!', 'success')
      }
      await loadDriverParcels()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Parcel action failed.'
      if (action === 'deliver') setOtpError(msg)
      else showToast(msg, 'error')
    } finally {
      setParcelBusy(null)
    }
  }
  const {
    driver,
    incoming,
    activeRide,
    completedSummary,
    dismissCompletionSummary,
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
    refreshAll,
    toggleAvailability,
    retryGps,
    acceptRequest,
    declineRequest,
    startActiveRide,
    completeActiveRide,
    cancelActiveRide,
  } = useDriver()

  const focusRide = activeRide || incoming[0] || null
  const locFreshness = describeDriverLocation(gpsVerifiedLocation)
  const canGoOnline = gpsReady && gpsState === 'active'

  return (
    <div className="mx-auto flex h-full w-full max-w-[1600px] flex-col gap-4 p-4 sm:p-6 lg:grid lg:min-h-screen lg:grid-cols-12 lg:gap-6 lg:p-6">
      {/* Map Pane: strictly read-only — tapping map never changes driver location */}
      <div className="order-1 min-w-0 lg:order-2 lg:col-span-6 xl:col-span-8">
        <div className="flex h-full flex-col gap-2">
          <RideMap
            pickup={focusRide?.pickup || null}
            destination={focusRide?.destination || null}
            driverLocation={gpsVerifiedLocation}
            routeCoordinates={route && !route.is_fallback ? route.coordinates : undefined}
            isFallbackRoute={false}
            clickHint={null}
            className="h-[300px] w-full [@media(max-height:480px)]:h-[200px] sm:h-[360px] lg:h-[calc(100vh-48px)]"
          />
          {routeUnavailable && focusRide && (
            <StatusBanner variant="warning">
              Road route geometry is unavailable right now. Addresses and Navigate remain active.
            </StatusBanner>
          )}
        </div>
      </div>

      {/* Left Operational Column */}
      <div className="order-2 flex min-w-0 flex-col gap-4 lg:order-1 lg:col-span-6 xl:col-span-4">
        {health && !health.database.is_persistent && (
          <StatusBanner variant="database">{health.database.notice}</StatusBanner>
        )}

        {sessionExpired && (
          <StatusBanner variant="error">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Your session expired. Sign in again to continue.</span>
              <Link to="/login?role=driver" className="font-medium underline">
                Sign in
              </Link>
            </div>
          </StatusBanner>
        )}

        {pollError && !sessionExpired && (
          <StatusBanner variant="warning">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{pollError}</span>
              <button
                type="button"
                onClick={() => void refreshAll()}
                className="font-medium underline"
              >
                Retry
              </button>
            </div>
          </StatusBanner>
        )}

        {/* Driver Availability Control Card (automatic GPS only — no manual controls) */}
        <section className="rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-lg font-medium text-[var(--nr-text)]">Drive</h1>
                <GpsStatusIndicator state={gpsState} />
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--nr-secondary)]">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--nr-muted)]" strokeWidth={1.5} />
                <span className="truncate">
                  {gpsVerifiedLocation
                    ? gpsVerifiedLocation.label
                    : gpsState === 'getting'
                      ? 'Waiting for device GPS fix'
                      : 'No verified device GPS location'}
                </span>
              </p>
              {locFreshness && gpsState === 'active' && (
                <p className="mt-0.5 text-xs text-[var(--nr-muted)]">
                  Updated <span className="font-mono tabular-nums">{locFreshness.ageLabel}</span>
                  {locFreshness.isStale && <span className="text-[var(--nr-warning-text)]"> · Stale</span>}
                  {' · Active only while tab is open'}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void refreshAll()}
              aria-label="Refresh ride status"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] text-[var(--nr-secondary)] transition-colors hover:text-[var(--nr-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nr-accent)]"
            >
              <RefreshCw className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>

          {/* Mandatory GPS error / permission notice with Retry */}
          {(gpsState === 'permission_required' || gpsState === 'unavailable') && (
            <StatusBanner
              variant={gpsState === 'permission_required' ? 'warning' : 'error'}
              className="mt-3"
            >
              <div className="space-y-2">
                <p>
                  {gpsError ||
                    (gpsState === 'permission_required'
                      ? 'Location permission is required. Enable Location in your browser site settings to go online.'
                      : 'Device GPS is unavailable. Check location settings and retry.')}
                </p>
                {activeRide && (
                  <p className="text-[var(--nr-text)]">
                    Your active ride remains available. Complete or manage the trip safely below.
                  </p>
                )}
                <button
                  type="button"
                  onClick={retryGps}
                  className="inline-flex items-center gap-1.5 font-medium text-[var(--nr-text)] underline"
                >
                  Retry location
                </button>
              </div>
            </StatusBanner>
          )}

          <div className="mt-4">
            <Button
              variant={driver.is_online ? 'secondary' : 'success'}
              size="lg"
              fullWidth
              loading={toggling}
              disabled={
                (Boolean(activeRide) && driver.is_online) || (!driver.is_online && !canGoOnline)
              }
              onClick={() => void toggleAvailability()}
              className="min-h-[48px] whitespace-nowrap text-sm"
            >
              <Power className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              {driver.is_online
                ? 'Go offline'
                : gpsState === 'getting'
                  ? 'Waiting for GPS'
                  : 'Go online'}
            </Button>
          </div>

          {todaySummary && (
            <Link
              to="/driver/earnings"
              className="mt-3 flex items-center justify-between border-t border-[var(--nr-border-subtle)] pt-3 text-xs transition-colors hover:text-[var(--nr-text)]"
            >
              <span className="text-[var(--nr-muted)]">
                Today · {todaySummary.completedCount}{' '}
                {todaySummary.completedCount === 1 ? 'trip' : 'trips'}
              </span>
              <span className="font-mono font-medium text-[var(--nr-text)] tabular-nums">
                {formatCurrency(todaySummary.grossFares)} gross
              </span>
            </Link>
          )}
        </section>

        {/* Server-confirmed Completion Summary */}
        {completedSummary && !activeRide && (
          <section
            aria-label="Ride completion summary"
            className="animate-fade-up rounded-2xl border border-[#4cc38a]/30 bg-[var(--nr-card)] p-5"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#4cc38a]/15 text-[var(--nr-positive-text)]">
                <CheckCircle2 className="h-5 w-5" strokeWidth={1.5} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                  {completedSummary.booking_code} · {getLegContext(completedSummary.trip_type).badge}
                </p>
                <h2 className="mt-0.5 text-lg font-medium text-[var(--nr-text)]">Ride completed</h2>
                <p className="mt-2 font-mono text-2xl font-medium text-[var(--nr-positive-text)] tabular-nums">
                  {formatCurrency(
                    completedSummary.fare_final ?? completedSummary.fare_estimated,
                    completedSummary.currency
                  )}
                </p>
                <p className="mt-0.5 text-xs text-[var(--nr-muted)]">
                  Gross fare (prototype estimate) · {formatDistance(completedSummary.distance_km)} ·{' '}
                  {formatDuration(completedSummary.duration_min)}
                </p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="lg"
              fullWidth
              onClick={dismissCompletionSummary}
              className="mt-4 min-h-[48px]"
            >
              Done
            </Button>
          </section>
        )}

        {/* Primary Operational Slot */}
        {loading ? (
          <div
            className="space-y-3 rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5"
            aria-label="Loading ride status"
          >
            <div className="h-5 w-32 rounded bg-[var(--nr-raised)]" />
            <div className="h-8 w-24 rounded bg-[var(--nr-raised)]" />
            <div className="h-16 w-full rounded-xl bg-[var(--nr-raised)]" />
            <div className="h-12 w-full rounded-[10px] bg-[var(--nr-raised)]" />
          </div>
        ) : activeRide ? (
          <ActiveTripCard
            booking={activeRide}
            route={route}
            routeTarget={routeTarget}
            onStart={() => void startActiveRide()}
            onComplete={() => void completeActiveRide()}
            onCancel={() => void cancelActiveRide('Cancelled by driver')}
            onEarlyDropoffResolved={() => void refreshAll()}
            busyAction={
              busyBookingId === activeRide.id
                ? (busyAction as 'start' | 'complete' | 'cancel' | null)
                : null
            }
          />
        ) : activeParcel ? (
          <section
            aria-label={`Active parcel ${activeParcel.parcel_code}`}
            className="animate-fade-up space-y-4 rounded-2xl border border-[var(--nr-border-mid)] bg-[var(--nr-card)] p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                  <Package className="h-3.5 w-3.5" strokeWidth={1.5} />
                  {activeParcel.parcel_code} · {activeParcel.size_label}
                </p>
                <h2 className="mt-1 text-lg font-medium text-[var(--nr-text)]">
                  {activeParcel.status === 'accepted'
                    ? 'Pick up parcel'
                    : activeParcel.status === 'picked_up'
                      ? 'Start delivery transit'
                      : 'Verify recipient OTP to deliver'}
                </h2>
              </div>
              <span className="font-mono text-base font-medium text-[var(--nr-text)] tabular-nums">
                {formatCurrency(activeParcel.fare_estimated, activeParcel.currency)}
              </span>
            </div>

            <div className="space-y-2 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3.5 text-xs">
              <p className="text-[var(--nr-secondary)]">
                Pickup: <span className="font-medium text-[var(--nr-text)]">{activeParcel.pickup.address}</span>
                {activeParcel.sender_phone && ` (${activeParcel.sender_name} · ${activeParcel.sender_phone})`}
              </p>
              <p className="text-[var(--nr-secondary)]">
                Deliver: <span className="font-medium text-[var(--nr-text)]">{activeParcel.destination.address}</span>
                {activeParcel.recipient_phone && ` (${activeParcel.recipient_name} · ${activeParcel.recipient_phone})`}
              </p>
              {activeParcel.instructions && (
                <p className="text-[var(--nr-muted)]">Note: {activeParcel.instructions}</p>
              )}
            </div>

            {activeParcel.status === 'accepted' && (
              <Button
                fullWidth
                size="lg"
                loading={parcelBusy === `${activeParcel.id}:pickup`}
                onClick={() => void handleParcelAction(activeParcel.id, 'pickup')}
              >
                Confirm parcel pickup
              </Button>
            )}

            {activeParcel.status === 'picked_up' && (
              <Button
                fullWidth
                size="lg"
                variant="secondary"
                loading={parcelBusy === `${activeParcel.id}:transit`}
                onClick={() => void handleParcelAction(activeParcel.id, 'transit')}
              >
                Start delivery transit
              </Button>
            )}

            {(activeParcel.status === 'picked_up' || activeParcel.status === 'in_transit') && (
              <div className="space-y-2.5 border-t border-[var(--nr-border)] pt-3">
                <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--nr-text)]">
                  <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Enter recipient 6-digit OTP
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={deliveryOtp}
                    onChange={(e) => {
                      setDeliveryOtp(e.target.value.replace(/\D/g, '').slice(0, 6))
                      setOtpError(null)
                    }}
                    placeholder="000000"
                    className="h-11 min-w-0 flex-1 rounded-[10px] border border-[var(--nr-border-mid)] bg-[var(--nr-bg)] px-3.5 font-mono text-base tracking-widest text-[var(--nr-text)] focus:border-[var(--nr-border-focus)] focus:outline-none"
                  />
                  <Button
                    variant="success"
                    loading={parcelBusy === `${activeParcel.id}:deliver`}
                    disabled={deliveryOtp.length !== 6}
                    onClick={() => void handleParcelAction(activeParcel.id, 'deliver')}
                  >
                    Verify &amp; deliver
                  </Button>
                </div>
                {otpError && (
                  <p className="text-xs font-medium text-[var(--nr-negative-text)]">{otpError}</p>
                )}
              </div>
            )}
          </section>
        ) : incoming.length > 0 || incomingParcels.length > 0 ? (
          <div className="space-y-3">
            {incoming.map((req) => (
              <IncomingRequestCard
                key={req.id}
                booking={req}
                onAccept={() => void acceptRequest(req.id)}
                onDecline={() => void declineRequest(req.id)}
                busyAction={
                  busyBookingId === req.id ? (busyAction as 'accept' | 'decline' | null) : null
                }
              />
            ))}
            {incomingParcels.map((prc) => (
              <section
                key={prc.id}
                aria-label={`Incoming parcel request ${prc.parcel_code}`}
                className="animate-fade-up rounded-2xl border border-[#e5a93b]/35 bg-[var(--nr-card)] p-5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--nr-warning-text)]">
                      <Package className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Parcel request · {prc.size_label} (≤{prc.max_weight_kg} kg)
                    </p>
                    <p className="mt-1 font-mono text-xl font-medium text-[var(--nr-text)] tabular-nums">
                      {formatCurrency(prc.fare_estimated, prc.currency)}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                    {prc.parcel_code}
                    {prc.pickup_distance_km != null && ` · ${prc.pickup_distance_km.toFixed(1)} km away`}
                  </span>
                </div>
                <p className="mt-3 text-xs text-[var(--nr-secondary)]">
                  From <span className="text-[var(--nr-text)]">{prc.pickup.address}</span> to{' '}
                  <span className="text-[var(--nr-text)]">{prc.destination.address}</span>
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <Button
                    variant="secondary"
                    loading={parcelBusy === `${prc.id}:decline`}
                    disabled={parcelBusy !== null}
                    onClick={() => void handleParcelAction(prc.id, 'decline')}
                  >
                    Decline
                  </Button>
                  <Button
                    variant="primary"
                    loading={parcelBusy === `${prc.id}:accept`}
                    disabled={parcelBusy !== null}
                    onClick={() => void handleParcelAction(prc.id, 'accept')}
                  >
                    Accept parcel
                  </Button>
                </div>
              </section>
            ))}
          </div>
        ) : !completedSummary ? (
          <EmptyState
            icon={<MapPin className="h-5 w-5" strokeWidth={1.5} />}
            title={driver.is_online ? 'Waiting for ride requests' : 'You are offline'}
            description={
              driver.is_online
                ? `Online for ${formatCategoryLabel(driver.vehicle_type)} requests. New trips will appear here automatically.`
                : canGoOnline
                  ? 'No requests will arrive while you are offline. Go online when you are ready to drive.'
                  : 'No requests will arrive while you are offline. Device GPS permission and a fresh fix are required to go online.'
            }
            action={
              !driver.is_online && canGoOnline ? (
                <Button
                  variant="success"
                  size="lg"
                  onClick={() => void toggleAvailability()}
                  loading={toggling}
                  className="min-h-[48px]"
                >
                  <Power className="h-4 w-4" strokeWidth={1.5} />
                  Go online
                </Button>
              ) : !driver.is_online &&
                (gpsState === 'permission_required' || gpsState === 'unavailable') ? (
                <Button variant="secondary" size="lg" onClick={retryGps} className="min-h-[48px]">
                  Retry location
                </Button>
              ) : undefined
            }
          />
        ) : null}
      </div>
    </div>
  )
}
