import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Package,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import {
  parcelApi,
  type ParcelCategoryMeta,
  type ParcelEstimateResponse,
  type ParcelRecord,
  type ParcelSizeSpec,
} from '../services/parcelApi'
import type { LocationPoint } from '../types'
import { formatCurrency, formatDateTime, formatDistance, formatDuration } from '../utils/format'
import { LocationInput } from '../components/booking/LocationInput'
import { Badge } from '../components/common/Badge'
import { Button } from '../components/common/Button'
import { EmptyState, Modal, StatusBanner } from '../components/common/Feedback'
import { Input } from '../components/common/Input'
import { PassengerAppShell } from '../components/layout/PassengerAppShell'
import { RideMap } from '../components/map/RideMap'
import { HYDERABAD_CENTER } from '../utils/serviceArea'

const STATUS_BADGE: Record<string, { label: string; variant: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }> = {
  requested: { label: 'Waiting for driver', variant: 'neutral' },
  accepted: { label: 'Driver heading to pickup', variant: 'info' },
  picked_up: { label: 'Picked up', variant: 'info' },
  in_transit: { label: 'In transit', variant: 'info' },
  delivered: { label: 'Delivered (OTP verified)', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
}

export function ParcelPage() {
  const { user } = useAuth()
  const { showToast } = useToast()

  const [tab, setTab] = useState<'send' | 'list'>('send')
  const [categories, setCategories] = useState<ParcelCategoryMeta[]>([])
  const [sizes, setSizes] = useState<ParcelSizeSpec[]>([])
  const [restrictions, setRestrictions] = useState('')

  // Form state
  const [pickup, setPickup] = useState<LocationPoint | null>(null)
  const [destination, setDestination] = useState<LocationPoint | null>(null)
  const [senderName, setSenderName] = useState(user?.name || '')
  const [senderPhone, setSenderPhone] = useState(user?.phone || '')
  const [recipientName, setRecipientName] = useState('')
  const [recipientPhone, setRecipientPhone] = useState('')
  const [category, setCategory] = useState('documents')
  const [size, setSize] = useState<'small' | 'medium' | 'large'>('small')
  const [instructions, setInstructions] = useState('')

  const [estimate, setEstimate] = useState<ParcelEstimateResponse | null>(null)
  const [estimating, setEstimating] = useState(false)
  const [booking, setBooking] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // One-time revealed OTP (never stored in localStorage!)
  const [revealedOtp, setRevealedOtp] = useState<{ code: string; parcelCode: string } | null>(null)

  // List state
  const [parcels, setParcels] = useState<ParcelRecord[]>([])
  const [loadingList, setLoadingList] = useState(true)
  const [cancelTarget, setCancelTarget] = useState<ParcelRecord | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [regenBusyId, setRegenBusyId] = useState<string | null>(null)

  const loadParcels = useCallback(async () => {
    try {
      const res = await parcelApi.listPassenger()
      setParcels(res.parcels)
    } catch {
      // Quiet on initial load
    } finally {
      setLoadingList(false)
    }
  }, [])

  useEffect(() => {
    parcelApi
      .meta()
      .then((res) => {
        setCategories(res.categories)
        setSizes(res.sizes)
        setRestrictions(res.restrictions)
      })
      .catch(() => {})
    void loadParcels()
  }, [loadParcels])

  // Poll active parcel every 5s
  const hasActive = parcels.some(
    (p) => p.status !== 'delivered' && p.status !== 'cancelled'
  )
  useEffect(() => {
    if (!hasActive) return
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadParcels()
    }, 5000)
    return () => window.clearInterval(timer)
  }, [hasActive, loadParcels])

  const handleEstimate = async () => {
    setFormError(null)
    if (!pickup || !destination) {
      setFormError('Select both pickup and delivery addresses from search suggestions.')
      return
    }
    setEstimating(true)
    try {
      const res = await parcelApi.estimate(pickup, destination, size)
      setEstimate(res)
    } catch (err) {
      setEstimate(null)
      setFormError(err instanceof Error ? err.message : 'Unable to calculate parcel fare.')
    } finally {
      setEstimating(false)
    }
  }

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    if (!pickup || !destination) {
      setFormError('Select valid pickup and delivery addresses first.')
      return
    }
    setBooking(true)
    try {
      const res = await parcelApi.create({
        pickup,
        destination,
        sender_name: senderName.trim(),
        sender_phone: senderPhone.trim(),
        recipient_name: recipientName.trim(),
        recipient_phone: recipientPhone.trim(),
        category,
        size,
        instructions: instructions.trim() || undefined,
      })
      setRevealedOtp({ code: res.recipient_otp, parcelCode: res.parcel.parcel_code })
      setParcels((prev) => [res.parcel, ...prev])
      setPickup(null)
      setDestination(null)
      setRecipientName('')
      setRecipientPhone('')
      setInstructions('')
      setEstimate(null)
      setTab('list')
      showToast(`Parcel ${res.parcel.parcel_code} requested.`, 'success')
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create parcel booking.')
    } finally {
      setBooking(false)
    }
  }

  const handleCancel = async () => {
    if (!cancelTarget || cancelling) return
    setCancelling(true)
    try {
      const res = await parcelApi.cancel(cancelTarget.id, 'Cancelled by sender')
      setParcels((prev) => prev.map((p) => (p.id === cancelTarget.id ? res.parcel : p)))
      setCancelTarget(null)
      showToast('Parcel booking cancelled.', 'info')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not cancel parcel.', 'error')
    } finally {
      setCancelling(false)
    }
  }

  const handleRegenOtp = async (parcel: ParcelRecord) => {
    setRegenBusyId(parcel.id)
    try {
      const res = await parcelApi.regenerateOtp(parcel.id)
      setRevealedOtp({ code: res.recipient_otp, parcelCode: res.parcel.parcel_code })
      showToast('New recipient OTP generated.', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not regenerate OTP.', 'error')
    } finally {
      setRegenBusyId(null)
    }
  }

  const activeParcel =
    parcels.find((p) => p.status !== 'delivered' && p.status !== 'cancelled') || null

  return (
    <PassengerAppShell>
      <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 md:pt-10 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-medium tracking-tight text-[var(--nr-text)]">Parcel</h1>
            <p className="mt-1.5 text-sm text-[var(--nr-secondary)]">
              Send ordinary permitted parcels across Hyderabad with recipient OTP delivery verification
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('send')}
              className={`rounded-[8px] px-3.5 py-2 text-xs font-medium transition-colors ${
                tab === 'send'
                  ? 'bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]'
                  : 'border border-[var(--nr-border)] bg-[var(--nr-card)] text-[var(--nr-secondary)] hover:text-[var(--nr-text)]'
              }`}
            >
              Send parcel
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('list')
                void loadParcels()
              }}
              className={`rounded-[8px] px-3.5 py-2 text-xs font-medium transition-colors ${
                tab === 'list'
                  ? 'bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]'
                  : 'border border-[var(--nr-border)] bg-[var(--nr-card)] text-[var(--nr-secondary)] hover:text-[var(--nr-text)]'
              }`}
            >
              My parcels ({parcels.length})
            </button>
          </div>
        </div>

        {tab === 'send' ? (
          <div className="mt-6 grid items-start gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleBook}
              className="space-y-5 rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5 sm:p-6 lg:col-span-6"
            >
              <div className="space-y-3">
                <LocationInput
                  label="Pickup address"
                  placeholder="Search sender pickup in Hyderabad"
                  value={pickup}
                  onChange={(loc) => {
                    setPickup(loc)
                    setEstimate(null)
                  }}
                  markerVariant="pickup"
                />
                <LocationInput
                  label="Delivery address"
                  placeholder="Search recipient address in Hyderabad"
                  value={destination}
                  onChange={(loc) => {
                    setDestination(loc)
                    setEstimate(null)
                  }}
                  markerVariant="destination"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="Sender name"
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  required
                />
                <Input
                  label="Sender contact"
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  required
                />
                <Input
                  label="Recipient name"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  required
                />
                <Input
                  label="Recipient contact"
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="parcel-category"
                  className="mb-2 block text-sm font-medium text-[var(--nr-text)]"
                >
                  Parcel category
                </label>
                <select
                  id="parcel-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="h-11 w-full rounded-[10px] border border-[var(--nr-border-mid)] bg-[var(--nr-bg)] px-3.5 text-sm text-[var(--nr-text)] focus:border-[var(--nr-border-focus)] focus:outline-none"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <p className="mb-2 text-sm font-medium text-[var(--nr-text)]">Size & weight limit</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {sizes.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSize(s.id)
                        setEstimate(null)
                      }}
                      className={`rounded-xl border p-3 text-left transition-colors ${
                        size === s.id
                          ? 'border-[var(--nr-accent)] bg-[var(--nr-raised)]'
                          : 'border-[var(--nr-border)] bg-[var(--nr-bg)] hover:border-[var(--nr-border-strong)]'
                      }`}
                    >
                      <p className="text-sm font-medium text-[var(--nr-text)]">{s.label}</p>
                      <p className="mt-0.5 text-xs text-[var(--nr-secondary)]">
                        Up to {s.max_weight_kg} kg
                      </p>
                      <p className="text-[11px] text-[var(--nr-muted)]">{s.max_dimensions}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="parcel-instructions"
                  className="mb-2 block text-sm font-medium text-[var(--nr-text)]"
                >
                  Delivery instructions (optional)
                </label>
                <textarea
                  id="parcel-instructions"
                  rows={2}
                  maxLength={300}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Gate number, floor, call on arrival..."
                  className="w-full resize-none rounded-[10px] border border-[var(--nr-border-mid)] bg-[var(--nr-bg)] px-3.5 py-2.5 text-sm text-[var(--nr-text)] placeholder:text-[var(--nr-muted)] focus:border-[var(--nr-border-focus)] focus:outline-none"
                />
              </div>

              {restrictions && <StatusBanner variant="info">{restrictions}</StatusBanner>}
              {formError && <StatusBanner variant="warning">{formError}</StatusBanner>}

              {estimate && (
                <div className="rounded-xl border border-[var(--nr-border-mid)] bg-[var(--nr-bg)] p-4 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--nr-secondary)]">Estimated parcel fare</span>
                    <span className="font-mono text-xl font-medium text-[var(--nr-text)] tabular-nums">
                      {formatCurrency(estimate.estimated_fare, estimate.currency)}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                    {formatDistance(estimate.route.distance_km)} · ~
                    {formatDuration(estimate.route.duration_min)} ·{' '}
                    {estimate.eligible_drivers_nearby > 0
                      ? `${estimate.eligible_drivers_nearby} live GPS drivers within 10 km`
                      : 'No eligible live GPS drivers within 10 km right now'}
                  </p>
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="secondary"
                  fullWidth
                  loading={estimating}
                  onClick={() => void handleEstimate()}
                >
                  Get fare estimate
                </Button>
                <Button
                  type="submit"
                  fullWidth
                  loading={booking}
                  disabled={!pickup || !destination}
                >
                  Confirm parcel booking
                </Button>
              </div>
            </form>

            <div className="lg:col-span-6">
              <RideMap
                pickup={pickup}
                destination={destination}
                routeCoordinates={
                  estimate?.route && !estimate.route.is_fallback
                    ? estimate.route.coordinates
                    : undefined
                }
                defaultCenter={HYDERABAD_CENTER}
                defaultZoom={13}
                className="h-[340px] w-full lg:h-[580px]"
                clickHint="Parcel delivery route"
              />
            </div>
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            {revealedOtp && (
              <div className="rounded-2xl border border-[#4cc38a]/35 bg-[#4cc38a]/10 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-2 text-sm font-medium text-[var(--nr-text)]">
                      <KeyRound className="h-4 w-4 text-[var(--nr-positive-text)]" strokeWidth={1.6} />
                      Recipient delivery OTP for {revealedOtp.parcelCode}
                    </p>
                    <p className="mt-1 text-xs text-[var(--nr-secondary)]">
                      Share this code with the recipient only. Shown once here; only a secure hash is stored.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      data-testid="parcel-otp-value"
                      className="rounded-xl border border-[var(--nr-border-mid)] bg-[var(--nr-card)] px-4 py-2 font-mono text-xl font-semibold tracking-widest text-[var(--nr-text)] tabular-nums"
                    >
                      {revealedOtp.code}
                    </span>
                    <button
                      type="button"
                      aria-label="Copy OTP"
                      onClick={() => {
                        void navigator.clipboard?.writeText(revealedOtp.code)
                        showToast('OTP copied.', 'info')
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--nr-border)] bg-[var(--nr-card)] text-[var(--nr-text)] hover:bg-[var(--nr-raised)]"
                    >
                      <Copy className="h-4 w-4" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeParcel && (
              <RideMap
                pickup={activeParcel.pickup}
                destination={activeParcel.destination}
                driverLocation={
                  activeParcel.driver?.location_status === 'live_gps'
                    ? activeParcel.driver.current_location
                    : null
                }
                defaultCenter={HYDERABAD_CENTER}
                defaultZoom={13}
                className="h-[260px] w-full sm:h-[300px]"
              />
            )}

            {loadingList ? (
              <div className="flex h-40 items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-[var(--nr-muted)]" strokeWidth={1.5} />
              </div>
            ) : parcels.length === 0 ? (
              <EmptyState
                icon={<Package className="h-5 w-5" strokeWidth={1.5} />}
                title="No parcel bookings yet"
                description="Send documents, sealed food, or small boxes across Hyderabad with real GPS drivers and OTP verification."
                action={<Button onClick={() => setTab('send')}>Send your first parcel</Button>}
              />
            ) : (
              <div className="space-y-3">
                {parcels.map((p) => {
                  const st = STATUS_BADGE[p.status] || { label: p.status, variant: 'neutral' as const }
                  const canCancel = p.status === 'requested' || p.status === 'accepted'
                  const canRegenOtp = p.status !== 'delivered' && p.status !== 'cancelled'
                  return (
                    <div
                      key={p.id}
                      className="rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
                            {p.parcel_code} · {p.size_label} (≤{p.max_weight_kg} kg)
                          </p>
                          <p className="mt-1 text-base font-medium text-[var(--nr-text)]">
                            {p.pickup.address.split(',')[0]} → {p.destination.address.split(',')[0]}
                          </p>
                          <p className="mt-0.5 text-xs text-[var(--nr-secondary)]">
                            To {p.recipient_name} · {formatDateTime(p.created_at)}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1.5">
                          <Badge variant={st.variant}>{st.label}</Badge>
                          <span className="font-mono text-sm font-medium text-[var(--nr-text)] tabular-nums">
                            {formatCurrency(p.fare_final ?? p.fare_estimated, p.currency)}
                          </span>
                        </div>
                      </div>

                      {p.driver ? (
                        <div className="mt-3 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3 text-xs text-[var(--nr-secondary)]">
                          <p>
                            Driver: <span className="font-medium text-[var(--nr-text)]">{p.driver.name}</span> ·{' '}
                            {p.driver.vehicle_model} · {p.driver.vehicle_plate}
                          </p>
                          <p className="mt-1 text-[var(--nr-muted)]">
                            {p.status === 'delivered' || p.status === 'cancelled'
                              ? 'Driver location sharing stopped.'
                              : p.driver.location_status === 'live_gps'
                                ? 'Live GPS active'
                                : 'Driver location unavailable'}
                          </p>
                        </div>
                      ) : p.status === 'requested' ? (
                        <p className="mt-3 text-xs text-[var(--nr-warning-text)]">
                          Waiting for a nearby driver within 10 km to accept.
                        </p>
                      ) : null}

                      {p.status === 'delivered' && (
                        <p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--nr-positive-text)]">
                          <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                          Delivery confirmed with recipient OTP.
                        </p>
                      )}
                      {p.status === 'cancelled' && (
                        <p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--nr-negative-text)]">
                          <XCircle className="h-4 w-4" strokeWidth={1.5} />
                          {p.cancel_reason || 'Cancelled'}
                        </p>
                      )}

                      <div className="mt-4 flex flex-wrap gap-2">
                        {canRegenOtp && (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={regenBusyId === p.id}
                            onClick={() => void handleRegenOtp(p)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
                            Regenerate OTP
                          </Button>
                        )}
                        {canCancel && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setCancelTarget(p)}
                          >
                            Cancel parcel
                          </Button>
                        )}
                        <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-[var(--nr-muted)]">
                          <ShieldCheck className="h-3.5 w-3.5 text-[var(--nr-positive-text)]" strokeWidth={1.5} />
                          OTP protected
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancel this parcel booking?"
      >
        <p className="text-sm text-[var(--nr-secondary)]">
          Parcel {cancelTarget?.parcel_code} will be cancelled immediately. Cancellation is only allowed before pickup.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setCancelTarget(null)}>
            Keep parcel
          </Button>
          <Button variant="danger" loading={cancelling} onClick={() => void handleCancel()}>
            Confirm cancel
          </Button>
        </div>
      </Modal>
    </PassengerAppShell>
  )
}
