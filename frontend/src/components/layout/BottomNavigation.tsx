import { NavLink, useLocation } from 'react-router-dom'
import { Bookmark, Grid2X2, Home, User } from 'lucide-react'

const ITEMS = [
  { to: '/', label: 'Home', icon: Home, match: (p: string) => p === '/' },
  { to: '/services', label: 'Services', icon: Grid2X2, match: (p: string) => p === '/services' },
  {
    to: '/activity',
    label: 'Activity',
    icon: Bookmark,
    match: (p: string) => p === '/activity' || p === '/rides',
  },
  {
    to: '/account',
    label: 'Account',
    icon: User,
    match: (p: string) => p === '/account' || p === '/profile',
  },
]

export function BottomNavigation() {
  const { pathname } = useLocation()

  if (
    pathname.startsWith('/driver') ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/register')
  ) {
    return null
  }

  return (
    <nav
      aria-label="Passenger bottom navigation"
      className="fixed bottom-3 left-1/2 z-[750] w-[calc(100%-24px)] max-w-[390px] -translate-x-1/2 md:hidden"
    >
      <div className="grid grid-cols-4 items-center gap-1 rounded-2xl border border-[var(--nr-border-mid)] bg-[var(--nr-deep-translucent)] p-1.5 shadow-[var(--nr-shadow-float)] backdrop-blur-md">
        {ITEMS.map((item) => {
          const Icon = item.icon
          const active = item.match(pathname)
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center justify-center gap-1 rounded-[10px] py-2 text-xs font-medium transition-colors duration-150 ${
                active
                  ? 'bg-[var(--nr-raised)] text-[var(--nr-text)] shadow-[inset_0_1px_0_var(--nr-raised-inset)]'
                  : 'text-[var(--nr-muted)] hover:text-[var(--nr-text)]'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" strokeWidth={1.5} />
              <span>{item.label}</span>
            </NavLink>
          )
        })}
      </div>
    </nav>
  )
}
