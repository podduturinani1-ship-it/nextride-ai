import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { authApi, type RegisterPayload } from '../services/authApi'
import { getStoredToken, setStoredToken } from '../services/api'
import type { AuthUser, HealthResponse, UserRole } from '../types'

interface AuthContextValue {
  user: AuthUser | null
  token: string | null
  loading: boolean
  health: HealthResponse | null
  login: (email: string, password: string, role: UserRole) => Promise<AuthUser>
  register: (payload: RegisterPayload) => Promise<AuthUser>
  logout: () => void
  refreshUser: () => Promise<void>
  updateLocalUser: (next: AuthUser) => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [token, setToken] = useState<string | null>(() => getStoredToken())
  const [loading, setLoading] = useState(true)
  const [health, setHealth] = useState<HealthResponse | null>(null)

  const refreshUser = useCallback(async () => {
    const existing = getStoredToken()
    if (!existing) {
      setUser(null)
      setToken(null)
      setLoading(false)
      return
    }
    try {
      const res = await authApi.me()
      setUser(res.user)
      setToken(existing)
    } catch {
      setStoredToken(null)
      setUser(null)
      setToken(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshUser()
    authApi
      .health()
      .then((res) => setHealth(res))
      .catch(() => setHealth(null))
  }, [refreshUser])

  const login = useCallback(async (email: string, password: string, role: UserRole) => {
    const res = await authApi.login(email, password, role)
    setStoredToken(res.token)
    setToken(res.token)
    setUser(res.user)
    return res.user
  }, [])

  const register = useCallback(async (payload: RegisterPayload) => {
    const res = await authApi.register(payload)
    setStoredToken(res.token)
    setToken(res.token)
    setUser(res.user)
    return res.user
  }, [])

  const logout = useCallback(() => {
    setStoredToken(null)
    setToken(null)
    setUser(null)
  }, [])

  const updateLocalUser = useCallback((next: AuthUser) => {
    setUser(next)
  }, [])

  return (
    <AuthContext.Provider
      value={{ user, token, loading, health, login, register, logout, refreshUser, updateLocalUser }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
