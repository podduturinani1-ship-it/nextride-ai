import type { LocationPoint } from '../types'

export const SERVICE_AREA_MESSAGE =
  'NextRide is currently available in Hyderabad and selected surrounding areas. This location is outside our service area.'

export const HYDERABAD_CENTER: [number, number] = [17.385, 78.4867]

const MIN_LAT = 17.05
const MAX_LAT = 17.85
const MIN_LNG = 78.0
const MAX_LNG = 78.85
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

export function isInHyderabadServiceArea(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false
  if (lat < MIN_LAT || lat > MAX_LAT || lng < MIN_LNG || lng > MAX_LNG) return false
  return haversineKm(HYDERABAD_CENTER[0], HYDERABAD_CENTER[1], lat, lng) <= MAX_RADIUS_KM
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
