import type { RideCategoryId } from './index'

export type AILanguage = 'en' | 'te' | 'hi'

export interface AIStatus {
  configured: boolean
  provider: string
  model_configured: boolean
  supported_languages: AILanguage[]
  places_source: string
  retention_policy: string
}

export interface AIConversation {
  id: string
  title: string
  language: AILanguage
  summary: string | null
  summary_updated_at: string | null
  message_count: number
  last_message_at: string | null
  created_at: string
  updated_at: string
}

export interface AIMessage {
  id: string
  conversation_id: string
  role: 'user' | 'assistant'
  content: string
  language: AILanguage
  provider?: string | null
  model?: string | null
  created_at: string
}

export interface AIPreferences {
  language: AILanguage
  memory_enabled: boolean
  preferred_vehicle_category: RideCategoryId | null
  travel_style: string | null
  remembered_notes: string[]
  has_saved_preferences: boolean
  updated_at: string | null
}

export type PlaceCategory =
  | 'restaurants'
  | 'food'
  | 'attractions'
  | 'shopping'
  | 'entertainment'
  | 'nearby'

export interface RecommendedPlace {
  name: string
  area: string
  category: PlaceCategory
  place_type: string | null
  lat: number
  lng: number
  distance_km: number
  maps_url: string
  rating: null
  price_level: null
  opening_hours: null
  source: string
}

export interface RecommendationsResponse {
  places: RecommendedPlace[]
  category: PlaceCategory
  query: string
  source: string
  error: string | null
  data_limitations: string
  reference_location: { lat: number; lng: number }
}

export interface EligibleReviewRide {
  booking_id: string
  booking_code: string
  trip_type: string
  category: RideCategoryId
  pickup_address: string
  destination_address: string
  fare_final: number | null
  currency: string
  completed_at: string
  driver_name: string | null
  vehicle_model: string | null
  vehicle_plate: string | null
}

export interface RideReview {
  id: string
  booking_id: string
  booking_code: string | null
  rating: number
  comment: string
  category: RideCategoryId | null
  source: 'modal' | 'activity' | 'chat_confirmed'
  created_at: string
}

export interface PendingAIAction {
  type: 'cancel_ride' | 'early_dropoff'
  booking_id: string | null
  booking_code: string | null
  status: string | null
  cancellable?: boolean
  eligible?: boolean
  existing_request?: {
    status: string
    location_address?: string
  } | null
  summary: string
}

export interface AIChatResponse {
  conversation: AIConversation
  user_message: AIMessage
  assistant_message: AIMessage
  recommendations: RecommendedPlace[]
  recommendations_meta: {
    category: PlaceCategory
    source: string
    data_limitations: string
    error: string | null
  } | null
  eligible_review_ride: EligibleReviewRide | null
  pending_action?: PendingAIAction | null
}
