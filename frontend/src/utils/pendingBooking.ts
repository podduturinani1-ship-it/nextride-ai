import type { LocationPoint, RideCategoryId } from '../types'

const PENDING_KEY = 'nextride_pending_booking'

export type UnifiedJourneyMode = 'direct' | 'metro' | 'two_stage'

export interface PendingBookingDraft {
  pickup: LocationPoint
  destination: LocationPoint
  category: RideCategoryId
  journeyMode?: UnifiedJourneyMode
}

/**
 * Temporarily preserves a guest's selected pickup, destination, journey mode,
 * and vehicle category across the login redirect. Stores NO credentials or PII.
 */
export function savePendingBooking(draft: PendingBookingDraft): void {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(draft))
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function consumePendingBooking(): PendingBookingDraft | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY)
    if (!raw) return null
    sessionStorage.removeItem(PENDING_KEY)
    const parsed = JSON.parse(raw) as Partial<PendingBookingDraft>
    if (
      parsed &&
      parsed.pickup &&
      typeof parsed.pickup.lat === 'number' &&
      typeof parsed.pickup.lng === 'number' &&
      typeof parsed.pickup.address === 'string' &&
      parsed.destination &&
      typeof parsed.destination.lat === 'number' &&
      typeof parsed.destination.lng === 'number' &&
      typeof parsed.destination.address === 'string' &&
      typeof parsed.category === 'string'
    ) {
      return parsed as PendingBookingDraft
    }
    return null
  } catch {
    return null
  }
}
