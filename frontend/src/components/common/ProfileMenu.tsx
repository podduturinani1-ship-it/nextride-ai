import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, LogOut, Star, Tag, User } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import type { PassengerUser } from '../../types'
import { PromotionsModal } from './PromotionsModal'

export function ProfileMenu({ compact = false }: { compact?: boolean }) {
  const { user, logout } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [promosOpen, setPromosOpen] = useState(false)
  const ref = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    if (open) {
      document.addEventListener('mousedown', onOutside)
      document.addEventListener('keydown', onEsc)
    }
    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('keydown', onEsc)
    }
  }, [open])

  if (!user) return null
  const passenger = user.role === 'passenger' ? (user as PassengerUser) : null
  const rating = passenger?.rating ?? user.rating
  const avatarUrl = passenger?.avatar_url

  const handleSignOut = () => {
    setOpen(false)
    logout()
    showToast('Signed out', 'info')
    navigate('/')
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Open profile menu"
        data-testid="profile-menu-trigger"
        className={`flex items-center gap-2 rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-card)] text-sm font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-raised)] ${
          compact ? 'h-9 px-2' : 'px-2.5 py-1.5'
        }`}
      >
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={user.name}
            className="h-6 w-6 rounded-full object-cover"
          />
        ) : (
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--nr-raised)] text-xs font-semibold text-[var(--nr-text)]">
            {user.name.charAt(0).toUpperCase()}
          </span>
        )}
        {!compact && <span className="max-w-[110px] truncate">{user.name.split(' ')[0]}</span>}
        <ChevronDown className="h-3.5 w-3.5 text-[var(--nr-muted)]" strokeWidth={1.6} />
      </button>

      {open && (
        <div
          role="menu"
          data-testid="profile-menu-dropdown"
          className="fixed right-3 top-14 z-[880] w-[260px] overflow-hidden rounded-2xl border border-[var(--nr-border-mid)] bg-[var(--nr-card)] shadow-[var(--nr-shadow-panel)] md:absolute md:right-0 md:top-[calc(100%+8px)]"
        >
          {/* Header: real name, avatar, and rating ONLY if present in DB */}
          <div className="flex items-center gap-3 border-b border-[var(--nr-border)] bg-[var(--nr-bg)] px-4 py-4">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={user.name}
                className="h-11 w-11 shrink-0 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--nr-raised)] text-base font-semibold text-[var(--nr-text)]">
                {user.name.charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-[var(--nr-text)]">{user.name}</p>
              {typeof rating === 'number' && Number.isFinite(rating) ? (
                <p className="mt-0.5 inline-flex items-center gap-1 rounded-md border border-[var(--nr-border)] bg-[var(--nr-card)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--nr-text)] tabular-nums">
                  <Star className="h-3 w-3 fill-[#e5a93b] text-[#e5a93b]" strokeWidth={1.5} />
                  {rating.toFixed(2)}
                </p>
              ) : (
                <p className="mt-0.5 text-xs capitalize text-[var(--nr-muted)]">{user.role}</p>
              )}
            </div>
          </div>

          <div className="p-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                navigate(user.role === 'driver' ? '/driver/account' : '/account')
              }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-raised)]"
            >
              <User className="h-4 w-4 text-[var(--nr-secondary)]" strokeWidth={1.6} />
              <span>Manage account</span>
            </button>

            {user.role === 'passenger' && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  setPromosOpen(true)
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-raised)]"
              >
                <Tag className="h-4 w-4 text-[var(--nr-secondary)]" strokeWidth={1.6} />
                <span>Promotions</span>
              </button>
            )}

            <div className="my-1 border-t border-[var(--nr-border-subtle)]" />

            <button
              type="button"
              role="menuitem"
              onClick={handleSignOut}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[var(--nr-negative-text)] transition-colors hover:bg-[var(--nr-raised)]"
            >
              <LogOut className="h-4 w-4" strokeWidth={1.6} />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}

      <PromotionsModal open={promosOpen} onClose={() => setPromosOpen(false)} />
    </div>
  )
}
