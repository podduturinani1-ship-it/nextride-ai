import { Link, useLocation } from 'react-router-dom'
import { BrandLogo } from './Navbar'

export function Footer() {
  const { pathname } = useLocation()
  if (pathname.startsWith('/driver')) {
    return null
  }
  return (
    <footer className="hidden border-t border-[var(--nr-border)] bg-[var(--nr-deep)] text-[var(--nr-secondary)] md:block">
      <div className="mx-auto max-w-[1440px] px-6 py-10 lg:px-8">
        <div className="flex flex-col justify-between gap-8 md:flex-row">
          <div className="max-w-sm space-y-3">
            <BrandLogo />
            <p className="text-sm leading-relaxed text-[var(--nr-muted)]">
              Direct rides, metro-assisted journeys, and two-stage outer-corridor allocation across
              Hyderabad
            </p>
          </div>
          <div className="grid grid-cols-2 gap-12 text-sm">
            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--nr-text)]">Passenger</p>
              <ul className="space-y-2 text-[var(--nr-muted)]">
                <li>
                  <Link to="/" className="transition-colors hover:text-[var(--nr-text)]">
                    Home
                  </Link>
                </li>
                <li>
                  <Link to="/services" className="transition-colors hover:text-[var(--nr-text)]">
                    Services
                  </Link>
                </li>
                <li>
                  <Link to="/activity" className="transition-colors hover:text-[var(--nr-text)]">
                    Activity
                  </Link>
                </li>
                <li>
                  <Link to="/account" className="transition-colors hover:text-[var(--nr-text)]">
                    Account
                  </Link>
                </li>
              </ul>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--nr-text)]">Platform</p>
              <ul className="space-y-2 text-[var(--nr-muted)]">
                <li>
                  <Link to="/ride" className="transition-colors hover:text-[var(--nr-text)]">
                    Plan a ride
                  </Link>
                </li>
                <li>
                  <Link to="/login?role=driver" className="transition-colors hover:text-[var(--nr-text)]">
                    Driver portal
                  </Link>
                </li>
                <li>Hyderabad service area</li>
              </ul>
            </div>
          </div>
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nr-border-subtle)] pt-5 text-xs text-[var(--nr-muted)]">
          <p>© {new Date().getFullYear()} NextRide AI · Academic prototype for Hyderabad mobility</p>
          <p>Fares, ETAs, and transit timings shown are prototype estimates</p>
        </div>
      </div>
    </footer>
  )
}
