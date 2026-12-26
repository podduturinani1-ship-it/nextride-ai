import type { Booking, LocationPoint, RideCategoryId, RouteInfo } from './index'

export interface DemandZoneInfo {
  id: string
  name: string
  address: string
  lat: number
  lng: number
  zone_type: string
  safety_note: string
  simulated_demand_score: number
  demand_is_simulated: boolean
}

export interface TwoStageLegPlan {
  label: string
  pickup: LocationPoint
  destination: LocationPoint
  distance_km: number
  duration_min: number
  estimated_fare: number
  route: RouteInfo
  live_available_drivers: number
}

export interface TwoStagePlanOption {
  category: RideCategoryId
  category_name: string
  intermediate_point: DemandZoneInfo
  stage_1: TwoStageLegPlan
  stage_2: TwoStageLegPlan
  transfer_wait_min: number
  combined_distance_km: number
  combined_fare: number
  combined_time_min: number
  currency: string
  is_estimate: boolean
  second_driver_requires_explicit_accept: boolean
}

export interface TwoStagePlanResponse {
  pickup: LocationPoint
  destination: LocationPoint
  direct: {
    mode: 'direct'
    category: RideCategoryId
    category_name: string
    distance_km: number
    duration_min: number
    estimated_fare: number
    currency: string
    route: RouteInfo
    live_drivers_near_destination: number
    is_estimate: boolean
  }
  two_stage_available: boolean
  unavailable_code: string | null
  unavailable_reason: string | null
  two_stage_plan: TwoStagePlanOption | null
  comparison: {
    direct_fare: number
    direct_time_min: number
    two_stage_fare: number
    two_stage_time_min: number
    cost_difference_inr: number
    time_difference_min: number
    summary: string
    disclaimer: string
  } | null
  rejected_candidates: Array<{ zone: string; reason: string }>
  demand_metadata: {
    is_simulated: boolean
    source: string
    score_explanation: string
    transfer_buffer_min: number
  }
}

export type TwoStageStatus =
  | 'planning'
  | 'awaiting_first_stage_driver'
  | 'awaiting_second_stage_driver'
  | 'both_drivers_confirmed'
  | 'first_stage_approaching'
  | 'first_stage_in_progress'
  | 'first_stage_completed'
  | 'at_intermediate_point'
  | 'second_stage_ready'
  | 'second_stage_in_progress'
  | 'completed'
  | 'safe_fallback_required'
  | 'allocation_failed'
  | 'cancelled'

export interface TwoStageJourney {
  id: string
  journey_code: string
  journey_type: 'two_stage_remote'
  trip_type: 'two_stage_remote'
  status: TwoStageStatus
  is_confirmed: boolean
  safety_warning: string | null
  road_category: RideCategoryId
  pickup: LocationPoint
  destination: LocationPoint
  plan: TwoStagePlanOption
  direct_comparison: TwoStagePlanResponse['comparison']
  stage_1_booking: Booking | null
  stage_2_booking: Booking | null
  status_history: Array<{ status: string; timestamp: string; note: string }>
  created_at: string
  updated_at: string
  completed_at?: string | null
  cancelled_at?: string | null
}
