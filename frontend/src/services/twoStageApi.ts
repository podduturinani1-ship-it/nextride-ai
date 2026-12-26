import { apiRequest } from './api'
import type { LocationPoint, RideCategoryId } from '../types'
import type { TwoStageJourney, TwoStagePlanResponse } from '../types/twoStage'

export const twoStageApi = {
  plan: (pickup: LocationPoint, destination: LocationPoint, road_category: RideCategoryId) =>
    apiRequest<TwoStagePlanResponse>('/two-stage/plan', {
      method: 'POST',
      body: { pickup, destination, road_category },
      auth: false,
    }),

  createJourney: (pickup: LocationPoint, destination: LocationPoint, road_category: RideCategoryId) =>
    apiRequest<{ journey: TwoStageJourney }>('/two-stage/journeys', {
      method: 'POST',
      body: { pickup, destination, road_category },
    }),

  listJourneys: () =>
    apiRequest<{ journeys: TwoStageJourney[]; active_journey: TwoStageJourney | null }>(
      '/two-stage/journeys'
    ),

  getJourney: (id: string) =>
    apiRequest<{ journey: TwoStageJourney }>(`/two-stage/journeys/${id}`),

  retrySecondStage: (id: string) =>
    apiRequest<{ journey: TwoStageJourney }>(`/two-stage/journeys/${id}/retry-second-stage`, {
      method: 'POST',
    }),

  markAtIntermediate: (id: string) =>
    apiRequest<{ journey: TwoStageJourney }>(`/two-stage/journeys/${id}/mark-at-intermediate`, {
      method: 'POST',
    }),

  cancelJourney: (id: string, reason?: string) =>
    apiRequest<{ journey: TwoStageJourney }>(`/two-stage/journeys/${id}/cancel`, {
      method: 'POST',
      body: reason ? { reason } : {},
    }),
}
