export function formatCurrency(amount: number, currency = 'INR'): string {
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(Math.round(amount))
  } catch {
    return `₹${Math.round(amount)}`
  }
}

export function formatDistance(km: number): string {
  if (km < 1) {
    return `${Math.round(km * 1000)} m`
  }
  return `${km.toFixed(1)} km`
}

export function formatDuration(min: number): string {
  const rounded = Math.max(1, Math.round(min))
  if (rounded < 60) return `${rounded} min`
  const h = Math.floor(rounded / 60)
  const m = rounded % 60
  return m > 0 ? `${h} hr ${m} min` : `${h} hr`
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  })
}

export function formatKolkataDate(iso?: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })
}

export function formatKolkataTime(iso?: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  })
}

function kolkataDayKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(date)
}

export function isTodayKolkata(iso?: string | null): boolean {
  if (!iso) return false
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return false
  return kolkataDayKey(date) === kolkataDayKey(new Date())
}

export function isWithinDaysKolkata(iso: string | null | undefined, days: number): boolean {
  if (!iso) return false
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return false
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000
  return date.getTime() >= cutoff
}

export function formatCategoryLabel(category: string): string {
  switch (category) {
    case 'bike':
      return 'Bike'
    case 'auto':
      return 'Auto'
    case 'economy':
      return 'Economy'
    case 'premium':
      return 'Premium'
    default:
      return category
  }
}

export function formatStatusLabel(status: string): string {
  switch (status) {
    case 'requested':
      return 'Finding driver'
    case 'assigned':
      return 'Driver assigned'
    case 'accepted':
      return 'Driver on the way'
    case 'in_progress':
      return 'In progress'
    case 'completed':
      return 'Completed'
    case 'cancelled':
      return 'Cancelled'
    default:
      return status
  }
}

export function formatTripTypeLabel(tripType?: string): string {
  switch (tripType) {
    case 'metro_first_mile':
      return 'Metro first-mile'
    case 'metro_last_mile':
      return 'Metro last-mile'
    case 'two_stage_leg_1':
      return 'Two-Stage · Leg 1'
    case 'two_stage_leg_2':
      return 'Two-Stage · Leg 2'
    default:
      return 'Direct Ride'
  }
}

export interface LegContextInfo {
  badge: string
  isMultimodal: boolean
  isPrimaryVariant: 'info' | 'success' | 'neutral'
  pickupRole: string
  dropRole: string
  nextStepNote: string
}

export function getLegContext(tripType?: string): LegContextInfo {
  switch (tripType) {
    case 'metro_first_mile':
      return {
        badge: 'Metro first-mile',
        isMultimodal: true,
        isPrimaryVariant: 'info',
        pickupRole: 'Passenger pickup',
        dropRole: 'Origin Metro station',
        nextStepNote: 'Drop the passenger at the station entrance. The Metro leg is handled separately.',
      }
    case 'metro_last_mile':
      return {
        badge: 'Metro last-mile',
        isMultimodal: true,
        isPrimaryVariant: 'success',
        pickupRole: 'Destination Metro station',
        dropRole: 'Final destination',
        nextStepNote: 'Meet the passenger exiting the station and complete the final drop-off.',
      }
    case 'two_stage_leg_1':
      return {
        badge: 'Two-Stage · Leg 1',
        isMultimodal: true,
        isPrimaryVariant: 'info',
        pickupRole: 'Passenger pickup',
        dropRole: 'Transfer hub (not final stop)',
        nextStepNote: 'A separate Leg 2 driver handles the final stretch after your drop-off.',
      }
    case 'two_stage_leg_2':
      return {
        badge: 'Two-Stage · Leg 2',
        isMultimodal: true,
        isPrimaryVariant: 'success',
        pickupRole: 'Transfer hub pickup',
        dropRole: 'Final destination',
        nextStepNote: 'Start only after Leg 1 drops the passenger at the transfer hub.',
      }
    default:
      return {
        badge: 'Direct Ride',
        isMultimodal: false,
        isPrimaryVariant: 'neutral',
        pickupRole: 'Pickup',
        dropRole: 'Drop',
        nextStepNote: '',
      }
  }
}

export function buildNavigateUrl(lat?: number | null, lng?: number | null): string | null {
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    return null
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`
}

export interface LocationFreshness {
  sourceLabel: 'GPS' | 'Manual pin' | 'Simulated'
  isVerifiedGps: boolean
  isStale: boolean
  ageLabel: string
  updatedTimeLabel: string
}

export function describeDriverLocation(
  loc?: {
    label?: string | null
    source?: 'gps' | 'manual' | 'simulated'
    updated_at?: string | null
  } | null,
  nowMs = Date.now(),
  staleAfterSec = 60
): LocationFreshness | null {
  if (!loc) return null
  const isSimulated =
    loc.source === 'simulated' || Boolean(loc.label && loc.label.toLowerCase().includes('(simulated)'))
  const sourceLabel: LocationFreshness['sourceLabel'] = isSimulated
    ? 'Simulated'
    : loc.source === 'gps'
      ? 'GPS'
      : 'Manual pin'
  const updatedMs = loc.updated_at ? new Date(loc.updated_at).getTime() : NaN
  const hasTime = Number.isFinite(updatedMs)
  const ageSec = hasTime ? Math.max(0, Math.round((nowMs - updatedMs) / 1000)) : Infinity
  const isStale = !isSimulated && (!hasTime || ageSec > staleAfterSec)

  let ageLabel = 'Time unknown'
  if (hasTime) {
    if (ageSec < 10) ageLabel = 'Just now'
    else if (ageSec < 60) ageLabel = `${ageSec}s ago`
    else if (ageSec < 3600) ageLabel = `${Math.floor(ageSec / 60)}m ago`
    else ageLabel = `${Math.floor(ageSec / 3600)}h ago`
  }

  return {
    sourceLabel,
    isVerifiedGps: sourceLabel === 'GPS',
    isStale,
    ageLabel,
    updatedTimeLabel: hasTime ? formatKolkataTime(loc.updated_at) : '',
  }
}
