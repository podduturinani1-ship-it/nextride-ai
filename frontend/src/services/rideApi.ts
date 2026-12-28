import { apiRequest } from './api'
import type {
  Booking,
  DriverEarnings,
  DriverUser,
  FareEstimateResponse,
  LocationPoint,
  NearbyDriversResponse,
  PassengerUser,
  RideCategoryId,
  RiderDetails,
  SavedLocation,
} from '../types'

export const rideApi = {
  estimate: (pickup: LocationPoint, destination: LocationPoint) =>
    apiRequest<FareEstimateResponse>('/rides/estimate', {
      method: 'POST',
      body: { pickup, destination },
      auth: false,
    }),

  create: (
    pickup: LocationPoint,
    destination: LocationPoint,
    category: RideCategoryId,
    options?: {
      scheduled_for?: string
      rider_details?: RiderDetails
      promo_code?: string
    }
  ) =>
    apiRequest<{ booking: Booking }>('/rides', {
      method: 'POST',
      body: {
        pickup,
        destination,
        category,
        ...(options?.scheduled_for ? { scheduled_for: options.scheduled_for } : {}),
        ...(options?.rider_details ? { rider_details: options.rider_details } : {}),
        ...(options?.promo_code ? { promo_code: options.promo_code } : {}),
      },
    }),

  getById: (id: string) => apiRequest<{ booking: Booking }>(`/rides/${id}`),

  accept: (id: string) =>
    apiRequest<{ booking: Booking }>(`/rides/${id}/accept`, { method: 'POST' }),

  reject: (id: string) =>
    apiRequest<{ booking_id: string; status: string; reassigned: boolean }>(
      `/rides/${id}/reject`,
      { method: 'POST' }
    ),

  start: (id: string) =>
    apiRequest<{ booking: Booking }>(`/rides/${id}/start`, { method: 'POST' }),

  complete: (id: string) =>
    apiRequest<{ booking: Booking }>(`/rides/${id}/complete`, { method: 'POST' }),

  cancel: (id: string, reason?: string) =>
    apiRequest<{ booking: Booking }>(`/rides/${id}/cancel`, {
      method: 'POST',
      body: reason ? { reason } : {},
    }),

  requestEarlyDropoff: (id: string, location: LocationPoint, note?: string) =>
    apiRequest<{ booking: Booking }>(`/rides/${id}/early-dropoff`, {
      method: 'POST',
      body: { location, ...(note ? { note } : {}) },
    }),

  respondEarlyDropoff: (id: string, decision: 'accept' | 'decline') =>
    apiRequest<{ booking: Booking }>(`/rides/${id}/early-dropoff/respond`, {
      method: 'POST',
      body: { decision },
    }),
}

export const passengerApi = {
  profile: () => apiRequest<{ user: PassengerUser }>('/passengers/profile'),

  updateProfile: (payload: { name?: string; phone?: string }) =>
    apiRequest<{ user: PassengerUser }>('/passengers/profile', {
      method: 'PUT',
      body: payload,
    }),

  addSavedLocation: (payload: { label: string; address: string; lat: number; lng: number }) =>
    apiRequest<{ saved_locations: SavedLocation[] }>('/passengers/saved-locations', {
      method: 'POST',
      body: payload,
    }),

  deleteSavedLocation: (locId: string) =>
    apiRequest<{ saved_locations: SavedLocation[] }>(
      `/passengers/saved-locations/${locId}`,
      { method: 'DELETE' }
    ),

  rides: () =>
    apiRequest<{ rides: Booking[]; active_ride: Booking | null }>('/passengers/rides'),

  nearbyDrivers: (
    lat: number,
    lng: number,
    category?: RideCategoryId,
    radiusKm = 10
  ) => {
    const params = new URLSearchParams({
      lat: String(lat),
      lng: String(lng),
      radius_km: String(radiusKm),
    })
    if (category) params.set('category', category)
    return apiRequest<NearbyDriversResponse>(`/drivers/nearby?${params.toString()}`)
  },
}

export const driverApi = {
  profile: () => apiRequest<{ driver: DriverUser }>('/drivers/profile'),

  setAvailability: (is_online: boolean) =>
    apiRequest<{ driver: DriverUser }>('/drivers/availability', {
      method: 'PUT',
      body: { is_online },
    }),

  updateLocation: (
    lat: number,
    lng: number,
    label?: string,
    accuracy_m?: number | null
  ) =>
    apiRequest<{ driver: DriverUser }>('/drivers/location', {
      method: 'PUT',
      body: { lat, lng, label, source: 'gps', ...(accuracy_m != null ? { accuracy_m } : {}) },
    }),

  profileWithGps: () =>
    apiRequest<{ driver: DriverUser; gps_status: { eligible: boolean; reason: string } }>(
      '/drivers/profile'
    ),

  requests: () =>
    apiRequest<{ incoming_requests: Booking[]; active_ride: Booking | null }>(
      '/drivers/requests'
    ),

  earnings: () => apiRequest<DriverEarnings>('/drivers/earnings'),

  rides: () => apiRequest<{ rides: Booking[] }>('/drivers/rides'),
}
