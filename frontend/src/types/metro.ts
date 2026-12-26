import type { Booking, LocationPoint, RideCategoryId, RouteInfo } from './index'

export interface MetroStation {
  id: string
  name: string
  lat: number
  lng: number
  lines: string[]
  is_interchange: boolean
  straight_distance_km?: number
}

export interface MetroLineSegment {
  line_id: 'red' | 'blue' | 'green' | string
  line_name: string
  color: string
  from_station: string
  to_station: string
  stops_count: number
  stations: MetroStation[]
  coordinates: [number, number][]
}

export interface MetroRouteDetails {
  origin_station: MetroStation
  destination_station: MetroStation
  distance_km: number
  travel_time_min: number
  estimated_wait_min: number
  interchange_transfer_min: number
  total_metro_time_min: number
  interchange_count: number
  interchanges: MetroStation[]
  stops_count: number
  fare_inr: number
  fare_is_estimate: boolean
  is_schematic_route: boolean
  segments: MetroLineSegment[]
  stations: MetroStation[]
}

export interface RoadLegPlan {
  label: string
  pickup: LocationPoint
  destination: LocationPoint
  distance_km: number
  duration_min: number
  estimated_fare: number
  route: RouteInfo
  online_drivers_count: number
}

export interface MetroPlanOption {
  score: number
  category: RideCategoryId
  category_name: string
  origin_station: MetroStation
  destination_station: MetroStation
  first_mile: RoadLegPlan
  metro: MetroRouteDetails
  last_mile: RoadLegPlan
  total_distance_km: number
  total_fare: number
  total_time_min: number
  currency: string
  is_estimate: boolean
  selection_explanation: string
}

export interface DirectComparisonOption {
  mode: 'direct'
  category: RideCategoryId
  category_name: string
  distance_km: number
  duration_min: number
  estimated_fare: number
  eta_min: number
  eta_max: number
  currency: string
  route: RouteInfo
  online_drivers_count: number
  is_estimate: boolean
}

export interface MultimodalComparisonSummary {
  direct_fare: number
  direct_time_min: number
  metro_fare: number
  metro_time_min: number
  cost_difference_inr: number
  time_difference_min: number
  cheaper_option: 'metro' | 'direct' | 'equal'
  faster_option: 'metro' | 'direct' | 'equal'
  summary: string
  disclaimer: string
}

export interface MetroMetadata {
  network_name: string
  operator: string
  attribution: string
  data_source: string
  live_tracking_available: boolean
  fare_basis: string
  time_basis: string
  station_count: number
  line_count: number
}

export interface MultimodalPlanResponse {
  pickup: LocationPoint
  destination: LocationPoint
  direct: DirectComparisonOption
  metro_available: boolean
  unavailable_reason: string | null
  metro_plan: MetroPlanOption | null
  alternatives: Array<{
    origin_station: string
    destination_station: string
    total_fare: number
    total_time_min: number
    interchanges: number
    stops_count: number
  }>
  comparison: MultimodalComparisonSummary | null
  metro_metadata: MetroMetadata
}

export type JourneyStatus =
  | 'planned'
  | 'awaiting_first_mile_driver'
  | 'first_mile_assigned'
  | 'first_mile_in_progress'
  | 'awaiting_metro_journey'
  | 'metro_in_progress'
  | 'approaching_destination_station'
  | 'awaiting_last_mile_driver'
  | 'last_mile_assigned'
  | 'last_mile_in_progress'
  | 'completed'
  | 'cancelled'

export interface MetroTrackingState {
  sharing_enabled: boolean
  last_location: { lat: number; lng: number; updated_at: string } | null
  distance_to_dest_station_km: number
  eta_to_dest_station_min: number
  manual_arrival_confirmed: boolean
  note: string
}

export interface Journey {
  id: string
  journey_code: string
  trip_type: 'metro_assisted'
  status: JourneyStatus
  road_category: RideCategoryId
  pickup: LocationPoint
  destination: LocationPoint
  plan: MetroPlanOption
  direct_comparison: MultimodalComparisonSummary | null
  first_mile_booking: Booking | null
  last_mile_booking: Booking | null
  metro_tracking: MetroTrackingState | null
  status_history: Array<{ status: string; timestamp: string; note: string }>
  created_at: string
  updated_at: string
  completed_at?: string | null
  cancelled_at?: string | null
}
