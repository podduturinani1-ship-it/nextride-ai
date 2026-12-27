import { apiRequest } from './api'
import type {
  AIChatResponse,
  AIConversation,
  AILanguage,
  AIMessage,
  AIPreferences,
  AIStatus,
  EligibleReviewRide,
  PlaceCategory,
  RecommendationsResponse,
  RideReview,
} from '../types/ai'

export const aiApi = {
  status: () => apiRequest<AIStatus>('/ai/status'),

  chat: (payload: {
    message: string
    conversation_id?: string | null
    language?: AILanguage
  }) =>
    apiRequest<AIChatResponse>('/ai/chat', {
      method: 'POST',
      body: payload,
    }),

  listConversations: (limit = 30) =>
    apiRequest<{ conversations: AIConversation[]; retention_policy: string }>(
      `/ai/conversations?limit=${limit}`
    ),

  getConversation: (id: string, limit = 100) =>
    apiRequest<{ conversation: AIConversation; messages: AIMessage[] }>(
      `/ai/conversations/${id}?limit=${limit}`
    ),

  deleteConversation: (id: string) =>
    apiRequest<{ deleted: boolean; conversation_id: string; deleted_messages: number }>(
      `/ai/conversations/${id}`,
      { method: 'DELETE' }
    ),

  getPreferences: () =>
    apiRequest<{ preferences: AIPreferences; retention_policy: string }>('/ai/preferences'),

  updatePreferences: (payload: Partial<AIPreferences>) =>
    apiRequest<{ preferences: AIPreferences }>('/ai/preferences', {
      method: 'PUT',
      body: payload,
    }),

  deletePreferences: () =>
    apiRequest<{ deleted: boolean; preferences: AIPreferences }>('/ai/preferences', {
      method: 'DELETE',
    }),

  recommendations: (params: {
    category: PlaceCategory
    q?: string
    lat?: number
    lng?: number
    limit?: number
  }) => {
    const qs = new URLSearchParams({ category: params.category })
    if (params.q) qs.set('q', params.q)
    if (typeof params.lat === 'number' && typeof params.lng === 'number') {
      qs.set('lat', String(params.lat))
      qs.set('lng', String(params.lng))
    }
    if (params.limit) qs.set('limit', String(params.limit))
    return apiRequest<RecommendationsResponse>(`/ai/recommendations?${qs.toString()}`)
  },
}

export const reviewApi = {
  eligible: () =>
    apiRequest<{ eligible_rides: EligibleReviewRide[] }>('/reviews/eligible'),

  list: () => apiRequest<{ reviews: RideReview[] }>('/reviews'),

  forBooking: (bookingId: string) =>
    apiRequest<{ review: RideReview }>(`/reviews/booking/${bookingId}`),

  submit: (payload: {
    booking_id: string
    rating: number
    comment?: string
    source?: 'modal' | 'activity' | 'chat_confirmed'
  }) =>
    apiRequest<{ review: RideReview }>('/reviews', {
      method: 'POST',
      body: payload,
    }),
}
