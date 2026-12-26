import { apiRequest } from './api'
import type { LocationPoint, RideCategoryId } from '../types'
import type { Journey, MultimodalPlanResponse } from '../types/metro'

export const metroApi = {
  plan: (pickup: LocationPoint, destination: LocationPoint, road_category: RideCategoryId) =>
    apiRequest<MultimodalPlanResponse>('/metro/plan', {
      method: 'POST',
      body: { pickup, destination, road_category },
      auth: false,
    }),

  createJourney: (pickup: LocationPoint, destination: LocationPoint, road_category: RideCategoryId) =>
    apiRequest<{ journey: Journey }>('/journeys', {
      method: 'POST',
      body: { pickup, destination, road_category },
    }),

  listJourneys: () =>
    apiRequest<{ journeys: Journey[]; active_journey: Journey | null }>('/journeys'),

  getJourney: (id: string) =>
    apiRequest<{ journey: Journey }>(`/journeys/${id}`),

  startMetro: (id: string) =>
    apiRequest<{ journey: Journey }>(`/journeys/${id}/start-metro`, {
      method: 'POST',
    }),

  shareLocation: (id: string, lat: number, lng: number) =>
    apiRequest<{ journey: Journey }>(`/journeys/${id}/location`, {
      method: 'POST',
      body: { lat, lng },
    }),

  confirmArrivedStation: (id: string) =>
    apiRequest<{ journey: Journey }>(`/journeys/${id}/arrived-station`, {
      method: 'POST',
    }),

  requestLastMile: (id: string) =>
    apiRequest<{ journey: Journey }>(`/journeys/${id}/request-last-mile`, {
      method: 'POST',
    }),

  cancelJourney: (id: string, reason?: string) =>
    apiRequest<{ journey: Journey }>(`/journeys/${id}/cancel`, {
      method: 'POST',
      body: reason ? { reason } : {},
    }),
}
