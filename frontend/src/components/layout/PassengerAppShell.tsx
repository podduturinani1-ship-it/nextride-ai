import React from 'react'

export function PassengerAppShell({
  children,
  className = '',
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={`min-h-[calc(100vh-64px)] overflow-x-hidden bg-[#141415] pb-24 text-[#ededed] md:pb-12 ${className}`}
    >
      {children}
    </div>
  )
}
