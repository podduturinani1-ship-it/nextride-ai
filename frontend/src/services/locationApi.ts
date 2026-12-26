import { apiRequest } from './api'
import type { LocationPoint, PlaceSuggestion, RouteInfo } from '../types'

export const locationApi = {
  search: (query: string, signal?: AbortSignal) =>
    apiRequest<{ results: PlaceSuggestion[]; source: string; error: string | null }>(
      `/locations/search?q=${encodeURIComponent(query)}&limit=5`,
      { auth: false, signal }
    ),

  reverse: (lat: number, lng: number) =>
    apiRequest<{ result: PlaceSuggestion; source: string; error: string | null }>(
      `/locations/reverse?lat=${lat}&lng=${lng}`,
      { auth: false }
    ),

  route: (pickup: LocationPoint, destination: LocationPoint) =>
    apiRequest<RouteInfo>('/locations/route', {
      method: 'POST',
      body: { pickup, destination },
      auth: false,
    }),
}
