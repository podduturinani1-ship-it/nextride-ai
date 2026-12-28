import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { usePassengerActiveRide } from '../../context/PassengerActiveRideContext'
import { BrandLogo } from './Navbar'
import { ThemeToggle } from '../common/ThemeToggle'
import { NotificationBell } from '../common/NotificationBell'
import { ProfileMenu } from '../common/ProfileMenu'

export function PassengerAppShell({
  children,
  className = '',
}: {
  children: React.ReactNode
  className?: string
}) {
  const { activeSummary } = usePassengerActiveRide()
  const { pathname } = useLocation()
  const onActiveScreen = pathname.startsWith('/ride/active')

  return (
    <div
      className={`min-h-[calc(100vh-64px)] overflow-x-hidden bg-[var(--nr-bg)] pb-24 text-[var(--nr-text)] md:pb-12 ${className}`}
    >
      {/* Compact mobile passenger header for instant theme toggle access without obstructing maps/CTAs */}
      <div className="sticky top-0 z-[690] flex h-12 items-center justify-between border-b border-[var(--nr-border)] bg-[var(--nr-deep-translucent)] px-4 backdrop-blur-md md:hidden">
        <BrandLogo />
        <div className="flex items-center gap-1.5">
          <NotificationBell />
          <ThemeToggle />
          <ProfileMenu compact />
        </div>
      </div>
      {activeSummary && !onActiveScreen && (
        <div className="border-b border-[#4cc38a]/25 bg-[var(--nr-card)]">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#4cc38a]" />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[var(--nr-text)] sm:text-sm">
                  {activeSummary.title}
                  <span className="ml-2 font-mono text-xs font-normal text-[var(--nr-muted)] tabular-nums">
                    {activeSummary.code}
                  </span>
                </p>
              </div>
            </div>
            <Link
              to={
                activeSummary.kind === 'direct'
                  ? `/ride/active/${activeSummary.id}`
                  : '/ride/active'
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] bg-[var(--nr-accent)] px-3 py-1.5 text-xs font-medium text-[var(--nr-accent-fg)] transition-colors hover:bg-[var(--nr-accent-hover)]"
            >
              View ride
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </Link>
          </div>
        </div>
      )}
      {children}
    </div>
  )
}
