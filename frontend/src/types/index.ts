export type UserRole = 'passenger' | 'driver'
export type RideCategoryId = 'bike' | 'auto' | 'economy' | 'premium'

export type BookingStatus =
  | 'requested'
  | 'assigned'
  | 'accepted'
  | 'in_progress'
  | 'completed'
  | 'cancelled'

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
  vehicle_type: RideCategoryId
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
  vehicle_type: RideCategoryId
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
  vehicle_type: RideCategoryId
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
  fare_final: number | null
  currency: string
  assignment_mode: string
  fare_is_simulated: boolean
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
  } | null
  driver?: PublicDriverInfo | null
  passenger?: PublicPassengerInfo | null
  /** Reserved for future metro / two-stage trip segments (unused in Stage 1). */
  segments?: unknown[]
}

export interface PlaceSuggestion {
  display_name: string
  short_name: string
  lat: number
  lng: number
  type?: string
  in_service_area?: boolean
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
  description: string
  capacity: number
  estimated_fare: number
  currency: string
  eta_min: number
  eta_max: number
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

export interface DriverEarnings {
  currency: string
  total_earnings: number
  completed_rides: number
  total_distance_km: number
  average_fare: number
  is_simulated: boolean
  recent_trips: Array<{
    _id: string
    booking_code: string
    category: RideCategoryId
    pickup_address: string
    destination_address: string
    distance_km: number
    duration_min: number
    fare_final: number
    completed_at: string
  }>
}

export interface HealthResponse {
  status: string
  service: string
  stage: string
  database: {
    mode: 'mongodb' | 'in_memory_fallback'
    is_persistent: boolean
    notice: string
  }
  external_services: {
    geocoding: string
    routing: string
    dispatch: string
  }
}
