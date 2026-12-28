import React from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import {
  ArrowRight,
  Clock,
  IndianRupee,
  LogOut,
  Navigation,
  User,
  WifiOff,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useDriver, type DriverConnectionStatus } from '../../context/DriverContext'
import { formatCategoryLabel } from '../../utils/format'
import { BrandLogo } from '../layout/Navbar'
import { ThemeToggle } from '../common/ThemeToggle'
import { NotificationBell } from '../common/NotificationBell'

const NAV_ITEMS = [
  {
    to: '/driver',
    label: 'Drive',
    icon: Navigation,
    match: (p: string) => p === '/driver',
  },
  {
    to: '/driver/earnings',
    label: 'Earnings',
    icon: IndianRupee,
    match: (p: string) => p === '/driver/earnings',
  },
  {
    to: '/driver/trips',
    label: 'Trips',
    icon: Clock,
    match: (p: string) => p === '/driver/trips' || p === '/driver/rides',
  },
  {
    to: '/driver/account',
    label: 'Account',
    icon: User,
    match: (p: string) => p === '/driver/account',
  },
]

export function DriverStatusPill({ status }: { status: DriverConnectionStatus }) {
  const meta =
    status === 'on_ride'
      ? { label: 'On ride', dot: 'bg-[#3b82f6]', text: 'text-[var(--nr-text)]', border: 'border-[#3b82f6]/35 bg-[#3b82f6]/10' }
      : status === 'online'
        ? { label: 'Online', dot: 'bg-[#4cc38a]', text: 'text-[var(--nr-positive-text)]', border: 'border-[#4cc38a]/25 bg-[#4cc38a]/10' }
        : status === 'reconnecting'
          ? { label: 'Reconnecting', dot: 'bg-[#e5a93b]', text: 'text-[var(--nr-warning-text)]', border: 'border-[#e5a93b]/25 bg-[#e5a93b]/10' }
          : status === 'device_offline'
            ? { label: 'No connection', dot: 'bg-[#e5484d]', text: 'text-[var(--nr-negative-text)]', border: 'border-[#e5484d]/25 bg-[#e5484d]/10' }
            : { label: 'Offline', dot: 'bg-[#85858b]', text: 'text-[var(--nr-secondary)]', border: 'border-[var(--nr-border-mid)] bg-[var(--nr-card)]' }

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-[8px] border px-2.5 py-1 text-xs font-medium ${meta.border} ${meta.text}`}
    >
      <span className={`h-2 w-2 rounded-full ${meta.dot}`} aria-hidden="true" />
      {meta.label}
    </span>
  )
}

export function DriverShell({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  const { logout } = useAuth()
  const { driver, connectionStatus, activeRide, deviceOnline, announcement } = useDriver()

  const isOnDriveScreen = pathname === '/driver'

  const handleLogout = () => {
    logout()
    window.location.replace('/')
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-[var(--nr-bg)] text-[var(--nr-text)] lg:flex">
      {/* Screen-reader live region for new requests and ride state changes */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Desktop Side Rail (240px deep graphite) */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-[600] lg:flex lg:w-[240px] lg:flex-col lg:border-r lg:border-[var(--nr-border)] lg:bg-[var(--nr-deep)]">
        <div className="flex h-16 items-center justify-between gap-2 border-b border-[var(--nr-border)] px-4">
          <BrandLogo />
          <div className="flex items-center gap-1">
            <NotificationBell />
            <ThemeToggle />
          </div>
        </div>

        <div className="px-4 pt-4">
          <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--nr-border)] bg-[var(--nr-card)] px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-[var(--nr-text)]">{driver.name}</p>
              <p className="truncate text-xs text-[var(--nr-muted)]">
                {formatCategoryLabel(driver.vehicle_type)} · {driver.vehicle_plate}
              </p>
            </div>
          </div>
          <div className="mt-2.5">
            <DriverStatusPill status={connectionStatus} />
          </div>
        </div>

        <nav className="mt-6 flex-1 space-y-1 px-3" aria-label="Driver navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = item.match(pathname)
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={`flex h-9 items-center gap-2.5 rounded-[8px] px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nr-accent)] ${
                  active
                    ? 'bg-[var(--nr-raised)] text-[var(--nr-text)] shadow-[inset_0_1px_0_var(--nr-raised-inset)]'
                    : 'text-[var(--nr-secondary)] hover:bg-[var(--nr-card)] hover:text-[var(--nr-text)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>{item.label}</span>
                {item.to === '/driver' && activeRide && !active && (
                  <span className="ml-auto h-2 w-2 rounded-full bg-[#3b82f6]" aria-label="Active ride" />
                )}
              </NavLink>
            )
          })}
        </nav>

        <div className="border-t border-[var(--nr-border)] p-3">
          <button
            type="button"
            onClick={handleLogout}
            className="flex h-9 w-full items-center gap-2.5 rounded-[8px] px-3 text-sm font-medium text-[var(--nr-secondary)] transition-colors hover:bg-[var(--nr-card)] hover:text-[var(--nr-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nr-accent)]"
          >
            <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile & Tablet Top Bar */}
      <header className="sticky top-0 z-[700] flex h-14 items-center justify-between gap-2 border-b border-[var(--nr-border)] bg-[var(--nr-deep-translucent)] px-4 backdrop-blur-md lg:hidden">
        <BrandLogo />
        <div className="flex items-center gap-1.5">
          <NotificationBell />
          <ThemeToggle />
          <DriverStatusPill status={connectionStatus} />
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex min-h-[calc(100vh-56px)] min-w-0 flex-1 flex-col lg:min-h-screen lg:pl-[240px]">
        {/* Persistent Device Offline Notice */}
        {!deviceOnline && (
          <div
            role="alert"
            className="flex items-center gap-2 border-b border-[#e5484d]/25 bg-[#e5484d]/10 px-4 py-2.5 text-xs font-medium text-[var(--nr-negative-text)]"
          >
            <WifiOff className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span>No internet connection. Live ride updates are paused until you reconnect.</span>
          </div>
        )}

        {/* Active Ride Return Strip when viewing Earnings / Trips / Account */}
        {activeRide && !isOnDriveScreen && (
          <Link
            to="/driver"
            className="flex min-h-[48px] items-center justify-between gap-3 border-b border-[#3b82f6]/30 bg-[#3b82f6]/12 px-4 py-2 text-sm font-medium text-[var(--nr-text)] transition-colors hover:bg-[#3b82f6]/18 sm:px-6"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#3b82f6]" aria-hidden="true" />
              <span className="truncate">
                Active ride · {activeRide.status === 'in_progress' ? 'In progress' : 'Head to pickup'} ({activeRide.booking_code})
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 text-xs text-[var(--nr-text)]">
              Return to Drive
              <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </span>
          </Link>
        )}

        <div className="min-w-0 flex-1 pb-[calc(88px+env(safe-area-inset-bottom))] lg:pb-0">
          {children}
        </div>
      </div>

      {/* Mobile & Tablet Floating Bottom Pill Navigation (matches Passenger BottomNavigation) */}
      <nav
        aria-label="Driver bottom navigation"
        className="fixed bottom-[max(12px,env(safe-area-inset-bottom))] left-1/2 z-[750] w-[calc(100%-24px)] max-w-[420px] -translate-x-1/2 lg:hidden"
      >
        <div className="grid grid-cols-4 items-center gap-1 rounded-2xl border border-[var(--nr-border-mid)] bg-[var(--nr-deep-translucent)] p-1.5 shadow-[var(--nr-shadow-float)] backdrop-blur-md">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = item.match(pathname)
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-[10px] py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nr-accent)] ${
                  active
                    ? 'bg-[var(--nr-raised)] text-[var(--nr-text)] shadow-[inset_0_1px_0_var(--nr-raised-inset)]'
                    : 'text-[var(--nr-muted)] hover:text-[var(--nr-text)]'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={1.5} />
                <span>{item.label}</span>
                {item.to === '/driver' && activeRide && !active && (
                  <span
                    className="absolute right-3 top-2 h-2 w-2 rounded-full bg-[#3b82f6]"
                    aria-label="Active ride"
                  />
                )}
              </NavLink>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
