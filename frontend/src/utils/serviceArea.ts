import type { LocationPoint } from '../types'

export const SERVICE_AREA_MESSAGE =
  'NextRide is currently available in Greater Hyderabad core districts and the Warangal-Hanamkonda local zone. This location is outside our service area.'

export const HYDERABAD_CENTER: [number, number] = [17.385, 78.4867]

interface ClientZone {
  id: string
  name: string
  cluster: string
  minLat: number
  maxLat: number
  minLng: number
  maxLng: number
}

// Mirrors enabled zones in backend/app/services/service_area.py (backend remains authoritative).
export const CLIENT_ENABLED_ZONES: ClientZone[] = [
  { id: 'hyderabad', name: 'Hyderabad', cluster: 'hyderabad_core', minLat: 17.24, maxLat: 17.56, minLng: 78.28, maxLng: 78.6 },
  { id: 'rangareddy', name: 'Rangareddy', cluster: 'hyderabad_core', minLat: 17.05, maxLat: 17.48, minLng: 78.1, maxLng: 78.75 },
  { id: 'medchal_malkajgiri', name: 'Medchal–Malkajgiri', cluster: 'hyderabad_core', minLat: 17.38, maxLat: 17.78, minLng: 78.3, maxLng: 78.82 },
  { id: 'sangareddy', name: 'Sangareddy Corridor', cluster: 'hyderabad_core', minLat: 17.42, maxLat: 17.68, minLng: 78.0, maxLng: 78.38 },
  { id: 'yadadri_bhuvanagiri', name: 'Yadadri Bhuvanagiri (West)', cluster: 'hyderabad_core', minLat: 17.28, maxLat: 17.65, minLng: 78.58, maxLng: 78.92 },
  { id: 'warangal_hanamkonda', name: 'Warangal–Hanamkonda', cluster: 'warangal_local', minLat: 17.88, maxLat: 18.12, minLng: 79.45, maxLng: 79.72 },
]

const MAX_RADIUS_KM = 65

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2
  return r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function findClientServiceZone(lat: number, lng: number): ClientZone | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  for (const z of CLIENT_ENABLED_ZONES) {
    if (lat >= z.minLat && lat <= z.maxLat && lng >= z.minLng && lng <= z.maxLng) {
      if (z.cluster === 'hyderabad_core' && haversineKm(HYDERABAD_CENTER[0], HYDERABAD_CENTER[1], lat, lng) > MAX_RADIUS_KM) {
        continue
      }
      return z
    }
  }
  return null
}

export function isInHyderabadServiceArea(lat: number, lng: number): boolean {
  return findClientServiceZone(lat, lng) !== null
}

const RECENT_KEY = 'nextride_recent_destinations'

export function getRecentDestinations(): LocationPoint[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is LocationPoint =>
        item &&
        typeof item.address === 'string' &&
        typeof item.lat === 'number' &&
        typeof item.lng === 'number' &&
        isInHyderabadServiceArea(item.lat, item.lng)
    )
  } catch {
    return []
  }
}

export function saveRecentDestination(loc: LocationPoint): void {
  if (!isInHyderabadServiceArea(loc.lat, loc.lng)) return
  try {
    const existing = getRecentDestinations().filter(
      (item) => item.address.toLowerCase() !== loc.address.toLowerCase()
    )
    const next = [loc, ...existing].slice(0, 4)
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage errors
  }
}
