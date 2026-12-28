import { apiRequest } from './api'

export interface AppNotification {
  id: string
  user_id: string
  role: 'passenger' | 'driver'
  type: string
  title: string
  body: string
  entity_type?: string | null
  entity_id?: string | null
  link_path?: string | null
  is_read: boolean
  read_at?: string | null
  created_at: string
}

export const notificationApi = {
  list: (limit = 50) =>
    apiRequest<{ notifications: AppNotification[]; unread_count: number }>(
      `/notifications?limit=${limit}`
    ),

  unreadCount: () =>
    apiRequest<{ unread_count: number }>('/notifications/unread-count'),

  markRead: (id: string) =>
    apiRequest<{ notification: AppNotification; unread_count: number }>(
      `/notifications/${id}/read`,
      { method: 'POST' }
    ),

  markAllRead: () =>
    apiRequest<{ marked_count: number; unread_count: number }>(
      '/notifications/read-all',
      { method: 'POST' }
    ),
}
