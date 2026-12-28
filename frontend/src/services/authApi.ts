import { apiRequest } from './api'
import type { AuthUser, DriverVehicleType, HealthResponse, UserRole } from '../types'

export interface RegisterPayload {
  role: UserRole
  name: string
  email: string
  phone: string
  password: string
  vehicle_type?: DriverVehicleType
  vehicle_model?: string
  vehicle_plate?: string
}

export const authApi = {
  health: () => apiRequest<HealthResponse>('/health', { auth: false }),

  register: (payload: RegisterPayload) =>
    apiRequest<{ token: string; user: AuthUser }>('/auth/register', {
      method: 'POST',
      body: payload,
      auth: false,
    }),

  login: (email: string, password: string, role: UserRole) =>
    apiRequest<{ token: string; user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: { email, password, role },
      auth: false,
    }),

  me: () => apiRequest<{ user: AuthUser }>('/auth/me'),
}
