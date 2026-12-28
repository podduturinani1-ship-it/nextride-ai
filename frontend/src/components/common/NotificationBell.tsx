import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, CheckCheck, Loader2, Package, Car } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { notificationApi, type AppNotification } from '../../services/notificationApi'
import { formatDateTime } from '../../utils/format'

export function NotificationBell({ className = '' }: { className?: string }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [markingAll, setMarkingAll] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const refreshUnread = useCallback(async () => {
    if (!user) return
    try {
      const res = await notificationApi.unreadCount()
      setUnreadCount(res.unread_count)
    } catch {
      // Quiet background poll
    }
  }, [user])

  const loadList = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setErrorMsg(null)
    try {
      const res = await notificationApi.list(40)
      setItems(res.notifications)
      setUnreadCount(res.unread_count)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load notifications.')
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    if (!user) {
      setItems([])
      setUnreadCount(0)
      return
    }
    void refreshUnread()
    const timer = window.setInterval(() => {
      if (!document.hidden) void refreshUnread()
    }, 15000)
    const onSync = (e: Event) => {
      const detail = (e as CustomEvent<{ unreadCount?: number }>).detail
      if (typeof detail?.unreadCount === 'number') {
        setUnreadCount(detail.unreadCount)
        if (detail.unreadCount === 0) {
          setItems((prev) => prev.map((it) => ({ ...it, is_read: true })))
        }
      }
    }
    window.addEventListener('nextride:notifications-sync', onSync)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('nextride:notifications-sync', onSync)
    }
  }, [user, refreshUnread])

  useEffect(() => {
    if (open) void loadList()
  }, [open, loadList])

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    if (open) document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [open])

  if (!user) return null

  const handleOpenItem = async (n: AppNotification) => {
    if (!n.is_read) {
      try {
        const res = await notificationApi.markRead(n.id)
        setItems((prev) => prev.map((it) => (it.id === n.id ? res.notification : it)))
        setUnreadCount(res.unread_count)
        window.dispatchEvent(
          new CustomEvent('nextride:notifications-sync', {
            detail: { unreadCount: res.unread_count },
          })
        )
      } catch {
        // Still allow navigation
      }
    }
    if (n.link_path) {
      setOpen(false)
      navigate(n.link_path)
    }
  }

  const handleMarkAll = async () => {
    if (markingAll || unreadCount === 0) return
    setMarkingAll(true)
    try {
      await notificationApi.markAllRead()
      setItems((prev) => prev.map((it) => ({ ...it, is_read: true })))
      setUnreadCount(0)
      window.dispatchEvent(
        new CustomEvent('nextride:notifications-sync', { detail: { unreadCount: 0 } })
      )
    } catch {
      setErrorMsg('Could not mark notifications as read.')
    } finally {
      setMarkingAll(false)
    }
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        title="Notifications"
        data-testid="notification-bell"
        className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-card)] text-[var(--nr-secondary)] transition-colors hover:bg-[var(--nr-raised)] hover:text-[var(--nr-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nr-accent)]"
      >
        <Bell className="h-[17px] w-[17px]" strokeWidth={1.6} />
        {unreadCount > 0 && (
          <span
            data-testid="notification-badge"
            className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--nr-negative)] px-1 font-mono text-[10px] font-medium text-[var(--nr-negative-fg)] tabular-nums"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notification centre"
          data-testid="notification-panel"
          className="animate-fade-up fixed right-3 top-14 z-[860] w-[calc(100vw-24px)] max-w-[360px] overflow-hidden rounded-2xl border border-[var(--nr-border-mid)] bg-[var(--nr-card)] shadow-[var(--nr-shadow-panel)] sm:absolute sm:left-auto sm:right-0 sm:top-[calc(100%+8px)] sm:w-[360px]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--nr-border)] bg-[var(--nr-bg)] px-4 py-3">
            <div>
              <h2 className="text-sm font-medium text-[var(--nr-text)]">Notifications</h2>
              <p className="text-[11px] text-[var(--nr-muted)]">
                {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => void handleMarkAll()}
                className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-card)] px-2.5 py-1 text-xs font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-raised)] disabled:opacity-50"
              >
                <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-[380px] overflow-y-auto">
            {loading ? (
              <div className="flex h-28 items-center justify-center">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--nr-muted)]" strokeWidth={1.5} />
              </div>
            ) : errorMsg ? (
              <p className="px-4 py-6 text-center text-xs text-[var(--nr-warning-text)]">
                {errorMsg}
              </p>
            ) : items.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--nr-muted)]">
                No notifications yet. Genuine ride and parcel updates will appear here.
              </p>
            ) : (
              <div className="divide-y divide-[var(--nr-border-subtle)]">
                {items.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => void handleOpenItem(n)}
                    className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--nr-raised)] ${
                      n.is_read ? '' : 'bg-[var(--nr-info)]/[0.06]'
                    }`}
                  >
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-bg)] text-[var(--nr-secondary)]">
                      {n.entity_type === 'parcel' ? (
                        <Package className="h-4 w-4" strokeWidth={1.5} />
                      ) : (
                        <Car className="h-4 w-4" strokeWidth={1.5} />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-medium text-[var(--nr-text)]">{n.title}</p>
                        {!n.is_read && (
                          <span
                            className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--nr-info)]"
                            aria-label="Unread"
                          />
                        )}
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-[var(--nr-secondary)]">
                        {n.body}
                      </p>
                      <p className="mt-1 font-mono text-[10px] text-[var(--nr-muted)] tabular-nums">
                        {formatDateTime(n.created_at)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
