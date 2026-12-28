export type UserRole = 'passenger' | 'driver'

export type RideCategoryId =
  | 'bike'
  | 'scooter'
  | 'auto'
  | 'auto_priority'
  | 'economy'
  | 'economy_non_ac'
  | 'sedan'
  | 'premium'
  | 'xl'
  | 'suv'

export type ParcelVehicleId = 'parcel_bike' | 'parcel_scooter' | 'parcel_auto'
export type DriverVehicleType = RideCategoryId | ParcelVehicleId

export type BookingStatus =
  | 'scheduled'
  | 'requested'
  | 'assigned'
  | 'accepted'
  | 'in_progress'
  | 'completed'
  | 'cancelled'

export interface RiderDetails {
  is_self: boolean
  name?: string
  country_code?: string
  phone?: string | null
  phone_masked?: string | null
  verified?: boolean
}

export interface LocationPoint {
  address: string
  lat: number
  lng: number
}

export interface SavedLocation extends LocationPoint {
  id: string
  label: string
}

export interface PassengerUser {
  id: string
  role: 'passenger'
  name: string
  email: string
  phone: string
  saved_locations: SavedLocation[]
  rating?: number | null
  avatar_url?: string | null
  created_at?: string
}

export interface DriverLocation {
  lat: number
  lng: number
  label: string
  source?: 'gps' | 'manual' | 'simulated'
  accuracy_m?: number | null
  updated_at?: string
}

export interface DriverUser {
  id: string
  role: 'driver'
  name: string
  email: string
  phone: string
  vehicle_type: DriverVehicleType
  vehicle_model: string
  vehicle_plate: string
  is_online: boolean
  current_location: DriverLocation | null
  rating: number | null
  total_trips: number
  total_earnings: number
  created_at?: string
}

export type AuthUser = PassengerUser | DriverUser

export interface PublicDriverInfo {
  id: string
  name: string
  vehicle_type: DriverVehicleType
  vehicle_model: string
  vehicle_plate: string
  rating: number | null
  current_location: DriverLocation | null
  location_status?: 'live_gps' | 'stale' | 'unavailable' | 'stopped'
  location_last_updated_at?: string | null
  phone_masked: string | null
}

export interface PublicPassengerInfo {
  id: string
  name: string
  phone_masked: string | null
}

export interface NearbyDriver {
  id: string
  vehicle_type: DriverVehicleType
  lat: number
  lng: number
  distance_km: number
  location_source: 'gps'
  updated_at?: string
}

export interface NearbyDriversResponse {
  drivers: NearbyDriver[]
  counts: {
    live_gps_available: number
    simulated_online_count: number
    total_online_matching: number
  }
  radius_km: number
  max_age_seconds: number
}

export interface StatusHistoryEntry {
  status: BookingStatus
  timestamp: string
  note: string
}

export interface Booking {
  id: string
  booking_code: string
  trip_type: 'standard' | 'metro_first_mile' | 'metro_last_mile' | string
  journey_id?: string | null
  segment_role?: 'first_mile' | 'last_mile' | string | null
  status: BookingStatus
  category: RideCategoryId
  pickup: LocationPoint
  destination: LocationPoint
  distance_km: number
  duration_min: number
  route_source: string
  fare_estimated: number
  original_fare?: number | null
  discount_amount?: number
  promo_code?: string | null
  fare_final: number | null
  currency: string
  assignment_mode: string
  fare_is_simulated: boolean
  scheduled_for_utc?: string | null
  scheduled_timezone?: string | null
  dispatch_window_minutes?: number | null
  dispatch_triggered_at?: string | null
  rider_details?: RiderDetails
  status_history: StatusHistoryEntry[]
  created_at: string
  updated_at: string
  completed_at?: string | null
  cancelled_at?: string | null
  cancel_reason?: string | null
  original_destination?: LocationPoint | null
  early_dropoff_request?: {
    status: 'pending' | 'accepted' | 'declined'
    location: LocationPoint
    note?: string
    requested_at: string
    resolved_at?: string | null
    fare_recalculated?: boolean
  } | null
  driver?: PublicDriverInfo | null
  passenger?: PublicPassengerInfo | null
  segments?: unknown[]
}

export interface PlaceSuggestion {
  display_name: string
  short_name: string
  lat: number
  lng: number
  type?: string
  in_service_area?: boolean
  zone_id?: string | null
  zone_name?: string | null
  address_found?: boolean
}

export interface RouteInfo {
  distance_km: number
  duration_min: number
  coordinates: [number, number][]
  source: 'osrm' | 'straight_line_estimate' | string
  is_fallback: boolean
  notice: string | null
}

export interface RideEstimateCategory {
  id: RideCategoryId
  name: string
  group?: string
  group_label?: string
  description: string
  capacity: number
  estimated_fare: number
  currency: string
  eta_min: number | null
  eta_max: number | null
  duration_min: number
  distance_km: number
  is_simulated_estimate: boolean
  online_drivers_count: number
  fare_breakdown: {
    base_fare: number
    distance_charge: number
    time_charge: number
    minimum_fare: number
  }
}

export interface FareEstimateResponse {
  route: RouteInfo
  categories: RideEstimateCategory[]
  fare_is_simulated: boolean
  currency: string
}

export interface PromotionItem {
  id: string
  code: string
  title: string
  description: string
  discount_type: 'percent' | 'fixed'
  discount_value: number
  max_discount: number | null
  min_fare: number
  valid_from: string | null
  valid_until: string | null
  eligible_categories: string[]
  usage_limit: number | null
  used_count: number
  per_user_limit: number
  is_active: boolean
  eligible_for_current_fare?: boolean
  user_redemptions?: number
}

export interface PromoValidationResponse {
  promotion: PromotionItem
  original_fare: number
  discount_amount: number
  final_estimated_fare: number
  currency: string
}

export interface RideHistoryItem {
  id: string
  booking_id: string
  booking_code: string
  passenger_id: string
  driver_id: string
  category: RideCategoryId
  pickup_address: string
  destination_address: string
  distance_km: number
  duration_min: number
  fare_final: number
  currency: string
  completed_at: string
}

export interface DriverEarnings {
  currency: string
  total_earnings: number
  completed_rides: number
  total_distance_km: number
  average_fare: number
  is_simulated: boolean
  recent_trips: RideHistoryItem[]
}

export interface HealthResponse {
  status: string
  service: string
  stage?: string
  database: {
    mode: string
    is_persistent: boolean
    reason: string | null
    notice?: string | null
    database_name?: string | null
    indexes_ready?: boolean
    collections: string[]
  }
}
