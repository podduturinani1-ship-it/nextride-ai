import React from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import type { UserRole } from '../../types'

export function ProtectedRoute({
  children,
  role,
}: {
  children: React.ReactNode
  role?: UserRole
}) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--nr-muted)]" />
      </div>
    )
  }

  if (!user) {
    const loginPath = role === 'driver' ? '/login?role=driver' : '/login'
    return <Navigate to={loginPath} state={{ from: location.pathname }} replace />
  }

  if (role && user.role !== role) {
    const redirect = user.role === 'driver' ? '/driver' : '/ride'
    return <Navigate to={redirect} replace />
  }

  return <>{children}</>
}
