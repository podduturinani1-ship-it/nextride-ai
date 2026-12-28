import { apiRequest } from './api'
import type { PromotionItem, PromoValidationResponse, RideCategoryId } from '../types'

export const promotionsApi = {
  list: (params?: { category?: RideCategoryId; fare?: number }) => {
    const qs = new URLSearchParams()
    if (params?.category) qs.set('category', params.category)
    if (typeof params?.fare === 'number') qs.set('fare', String(params.fare))
    const query = qs.toString()
    return apiRequest<{ promotions: PromotionItem[] }>(
      `/promotions${query ? `?${query}` : ''}`,
      { auth: false }
    )
  },

  validate: (code: string, category: RideCategoryId, fare: number) =>
    apiRequest<PromoValidationResponse>('/promotions/validate', {
      method: 'POST',
      body: { code, category, fare },
    }),
}
