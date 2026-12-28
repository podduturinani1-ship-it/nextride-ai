import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Bookmark, Grid2X2, Home, LogOut, Menu, User, X } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { ThemeToggle } from '../common/ThemeToggle'
import { NotificationBell } from '../common/NotificationBell'

export function BrandLogo() {
  return (
    <Link
      to="/"
      className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-[var(--nr-text)] transition-opacity hover:opacity-90"
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-[7px] bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 17L19 7" />
          <circle cx="5" cy="17" r="2.2" fill="currentColor" />
          <rect x="16.8" y="4.8" width="4.4" height="4.4" rx="1" fill="currentColor" />
        </svg>
      </span>
      <span className="text-base font-medium tracking-tight">
        NextRide <span className="text-[var(--nr-muted)]">AI</span>
      </span>
    </Link>
  )
}

export function Navbar() {
  const { user, logout } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [driverMenuOpen, setDriverMenuOpen] = useState(false)

  const isDriverArea = pathname.startsWith('/driver')
  const isAuthArea = pathname.startsWith('/login') || pathname.startsWith('/register')
  const isPassengerScreen = !isDriverArea && !isAuthArea

  if (isDriverArea) {
    return null
  }

  const handleLogout = () => {
    logout()
    setDriverMenuOpen(false)
    showToast('Signed out', 'info')
    navigate('/')
  }

  const desktopLink = (active: boolean) =>
    `inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-[8px] px-2.5 py-1.5 text-sm font-medium transition-colors duration-150 lg:px-3 ${
      active
        ? 'bg-[var(--nr-raised)] text-[var(--nr-text)] shadow-[inset_0_1px_0_var(--nr-raised-inset)]'
        : 'text-[var(--nr-secondary)] hover:bg-[var(--nr-card)] hover:text-[var(--nr-text)]'
    }`

  return (
    <header
      className={`sticky top-0 z-[700] border-b border-[var(--nr-border)] bg-[var(--nr-deep-translucent)] backdrop-blur-md ${
        isPassengerScreen ? 'hidden md:block' : 'block'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-4 lg:gap-8">
          <BrandLogo />

          {!isDriverArea && user?.role !== 'driver' && (
            <nav className="hidden items-center gap-0.5 md:flex lg:gap-1" aria-label="Primary navigation">
              <NavLink to="/" end className={({ isActive }) => desktopLink(isActive)}>
                <Home className="hidden h-4 w-4 lg:block" strokeWidth={1.5} />
                Home
              </NavLink>
              <NavLink to="/services" className={({ isActive }) => desktopLink(isActive)}>
                <Grid2X2 className="hidden h-4 w-4 lg:block" strokeWidth={1.5} />
                Services
              </NavLink>
              <NavLink
                to="/activity"
                className={({ isActive }) => desktopLink(isActive || pathname === '/rides')}
              >
                <Bookmark className="hidden h-4 w-4 lg:block" strokeWidth={1.5} />
                Activity
              </NavLink>
              <NavLink
                to="/account"
                className={({ isActive }) => desktopLink(isActive || pathname === '/profile')}
              >
                <User className="hidden h-4 w-4 lg:block" strokeWidth={1.5} />
                Account
              </NavLink>
            </nav>
          )}

          {(isDriverArea || user?.role === 'driver') && (
            <nav className="hidden items-center gap-1 md:flex" aria-label="Driver navigation">
              <NavLink to="/driver" end className={({ isActive }) => desktopLink(isActive)}>
                Dashboard
              </NavLink>
              <NavLink to="/driver/rides" className={({ isActive }) => desktopLink(isActive)}>
                Trip history
              </NavLink>
            </nav>
          )}
        </div>

        <div className="hidden shrink-0 items-center gap-1.5 md:flex lg:gap-2">
          <NotificationBell />
          <ThemeToggle />
          {!user ? (
            <>
              <Link
                to="/login?role=driver"
                className="shrink-0 whitespace-nowrap rounded-[8px] px-2.5 py-1.5 text-sm font-medium text-[var(--nr-secondary)] transition-colors hover:text-[var(--nr-text)] lg:px-3"
              >
                Drive
              </Link>
              <Link
                to="/login"
                className="shrink-0 whitespace-nowrap rounded-[8px] px-2.5 py-1.5 text-sm font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-card)] lg:px-3"
              >
                Log in
              </Link>
              <Link
                to="/register"
                className="shrink-0 whitespace-nowrap rounded-[8px] bg-[var(--nr-accent)] px-3.5 py-2 text-sm font-medium text-[var(--nr-accent-fg)] transition-colors hover:bg-[var(--nr-accent-hover)] lg:px-4"
              >
                Sign up
              </Link>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to={user.role === 'driver' ? '/driver' : '/account'}
                className="flex items-center gap-2 rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-card)] px-3 py-1.5 text-sm font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-raised)]"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--nr-raised)] text-xs font-medium text-[var(--nr-text)]">
                  {user.name.charAt(0).toUpperCase()}
                </span>
                <span>{user.name.split(' ')[0]}</span>
                <span className="text-xs text-[var(--nr-muted)]">{user.role === 'driver' ? 'Driver' : 'Passenger'}</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--nr-muted)] transition-colors hover:bg-[var(--nr-card)] hover:text-[var(--nr-text)]"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 md:hidden">
          <NotificationBell />
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setDriverMenuOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--nr-text)] hover:bg-[var(--nr-raised)]"
            aria-label="Toggle navigation menu"
          >
            {driverMenuOpen ? (
              <X className="h-5 w-5" strokeWidth={1.5} />
            ) : (
              <Menu className="h-5 w-5" strokeWidth={1.5} />
            )}
          </button>
        </div>
      </div>

      {driverMenuOpen && (
        <div className="border-t border-[var(--nr-border)] bg-[var(--nr-card)] px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            {user?.role === 'driver' ? (
              <>
                <NavLink
                  to="/driver"
                  onClick={() => setDriverMenuOpen(false)}
                  className="rounded-[8px] px-3 py-2.5 text-sm font-medium text-[var(--nr-text)] hover:bg-[var(--nr-raised)]"
                >
                  Dashboard
                </NavLink>
                <NavLink
                  to="/driver/rides"
                  onClick={() => setDriverMenuOpen(false)}
                  className="rounded-[8px] px-3 py-2.5 text-sm font-medium text-[var(--nr-text)] hover:bg-[var(--nr-raised)]"
                >
                  Trip history
                </NavLink>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="mt-1 rounded-[8px] border border-[var(--nr-border)] px-3 py-2.5 text-left text-sm font-medium text-[var(--nr-negative-text)] hover:bg-[var(--nr-raised)]"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <NavLink
                  to="/"
                  onClick={() => setDriverMenuOpen(false)}
                  className="rounded-[8px] px-3 py-2.5 text-sm font-medium text-[var(--nr-text)] hover:bg-[var(--nr-raised)]"
                >
                  Passenger home
                </NavLink>
                <NavLink
                  to="/login?role=driver"
                  onClick={() => setDriverMenuOpen(false)}
                  className="rounded-[8px] px-3 py-2.5 text-sm font-medium text-[var(--nr-secondary)] hover:bg-[var(--nr-raised)]"
                >
                  Driver login
                </NavLink>
                <NavLink
                  to="/register"
                  onClick={() => setDriverMenuOpen(false)}
                  className="mt-1 rounded-[8px] bg-[var(--nr-accent)] px-3 py-2.5 text-center text-sm font-medium text-[var(--nr-accent-fg)]"
                >
                  Create account
                </NavLink>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  )
}
