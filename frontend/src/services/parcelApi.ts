import { apiRequest } from './api'
import type { LocationPoint, PublicDriverInfo, PublicPassengerInfo, RouteInfo } from '../types'

export type ParcelStatus =
  | 'requested'
  | 'accepted'
  | 'picked_up'
  | 'in_transit'
  | 'delivered'
  | 'cancelled'

export interface ParcelCategoryMeta {
  id: string
  label: string
}

export interface ParcelSizeSpec {
  id: 'small' | 'medium' | 'large'
  label: string
  max_weight_kg: number
  max_dimensions: string
  base_fare: number
  per_km_rate: number
  min_fare: number
  eligible_vehicles: string[]
}

export interface ParcelRecord {
  id: string
  parcel_code: string
  status: ParcelStatus
  pickup: LocationPoint
  destination: LocationPoint
  sender_name: string
  sender_phone: string | null
  recipient_name: string
  recipient_phone: string | null
  category: string
  size: 'small' | 'medium' | 'large'
  size_label: string
  max_weight_kg: number
  max_dimensions: string
  instructions: string
  distance_km: number
  duration_min: number
  route_source: string
  fare_estimated: number
  fare_final: number | null
  currency: string
  otp_verified: boolean
  otp_attempts_remaining: number
  pickup_distance_km?: number
  status_history: Array<{ status: string; timestamp: string; note: string }>
  created_at: string
  updated_at: string
  picked_up_at?: string | null
  delivered_at?: string | null
  cancelled_at?: string | null
  cancel_reason?: string | null
  driver?: PublicDriverInfo | null
  passenger?: PublicPassengerInfo | null
}

export interface ParcelEstimateResponse {
  route: RouteInfo
  size: ParcelSizeSpec
  estimated_fare: number
  currency: string
  eligible_drivers_nearby: number
  fare_is_estimate: boolean
  restrictions: string
}

export const parcelApi = {
  meta: () =>
    apiRequest<{
      categories: ParcelCategoryMeta[]
      sizes: ParcelSizeSpec[]
      restrictions: string
    }>('/parcels/meta', { auth: false }),

  estimate: (pickup: LocationPoint, destination: LocationPoint, size: 'small' | 'medium' | 'large') =>
    apiRequest<ParcelEstimateResponse>('/parcels/estimate', {
      method: 'POST',
      body: { pickup, destination, size },
      auth: false,
    }),

  create: (payload: {
    pickup: LocationPoint
    destination: LocationPoint
    sender_name: string
    sender_phone: string
    recipient_name: string
    recipient_phone: string
    category: string
    size: 'small' | 'medium' | 'large'
    instructions?: string
  }) =>
    apiRequest<{ parcel: ParcelRecord; recipient_otp: string }>('/parcels', {
      method: 'POST',
      body: payload,
    }),

  listPassenger: () =>
    apiRequest<{ parcels: ParcelRecord[]; active_parcel: ParcelRecord | null }>('/parcels'),

  listDriver: () =>
    apiRequest<{
      incoming_parcels: ParcelRecord[]
      active_parcel: ParcelRecord | null
      past_parcels: ParcelRecord[]
    }>('/parcels/driver'),

  getById: (id: string) => apiRequest<{ parcel: ParcelRecord }>(`/parcels/${id}`),

  accept: (id: string) =>
    apiRequest<{ parcel: ParcelRecord }>(`/parcels/${id}/accept`, { method: 'POST' }),

  decline: (id: string) =>
    apiRequest<{ parcel_id: string; status: string }>(`/parcels/${id}/decline`, { method: 'POST' }),

  pickup: (id: string) =>
    apiRequest<{ parcel: ParcelRecord }>(`/parcels/${id}/pickup`, { method: 'POST' }),

  inTransit: (id: string) =>
    apiRequest<{ parcel: ParcelRecord }>(`/parcels/${id}/in-transit`, { method: 'POST' }),

  deliver: (id: string, otp: string) =>
    apiRequest<{ parcel: ParcelRecord }>(`/parcels/${id}/deliver`, {
      method: 'POST',
      body: { otp },
    }),

  regenerateOtp: (id: string) =>
    apiRequest<{ parcel: ParcelRecord; recipient_otp: string }>(
      `/parcels/${id}/regenerate-otp`,
      { method: 'POST' }
    ),

  cancel: (id: string, reason?: string) =>
    apiRequest<{ parcel: ParcelRecord }>(`/parcels/${id}/cancel`, {
      method: 'POST',
      body: reason ? { reason } : {},
    }),
}
