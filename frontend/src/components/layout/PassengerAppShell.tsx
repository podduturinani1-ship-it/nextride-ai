import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { usePassengerActiveRide } from '../../context/PassengerActiveRideContext'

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
      className={`min-h-[calc(100vh-64px)] overflow-x-hidden bg-[#141415] pb-24 text-[#ededed] md:pb-12 ${className}`}
    >
      {activeSummary && !onActiveScreen && (
        <div className="border-b border-[#4cc38a]/25 bg-[#19191b]">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#4cc38a]" />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[#ededed] sm:text-sm">
                  {activeSummary.title}
                  <span className="ml-2 font-mono text-xs font-normal text-[#85858b] tabular-nums">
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
              className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] bg-[#ededed] px-3 py-1.5 text-xs font-medium text-[#0f0f10] transition-colors hover:bg-white"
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
