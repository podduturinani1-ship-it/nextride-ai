import { useEffect, useState } from 'react'
import { Loader2, Tag } from 'lucide-react'
import { promotionsApi } from '../../services/promotionsApi'
import type { PromotionItem } from '../../types'
import { formatDateTime } from '../../utils/format'
import { Modal } from './Feedback'

export function PromotionsModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const [promos, setPromos] = useState<PromotionItem[]>([])
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    setErrorMsg(null)
    promotionsApi
      .list()
      .then((res) => setPromos(res.promotions))
      .catch((err) =>
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load offers.')
      )
      .finally(() => setLoading(false))
  }, [open])

  return (
    <Modal open={open} onClose={onClose} title="Promotions & offers">
      {loading ? (
        <div className="flex h-28 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--nr-muted)]" strokeWidth={1.5} />
        </div>
      ) : errorMsg ? (
        <p className="rounded-xl border border-[#e5a93b]/30 bg-[#e5a93b]/10 px-3.5 py-3 text-xs text-[var(--nr-warning-text)]">
          {errorMsg}
        </p>
      ) : promos.length === 0 ? (
        <div className="flex flex-col items-center py-8 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--nr-border)] bg-[var(--nr-raised)] text-[var(--nr-muted)]">
            <Tag className="h-5 w-5" strokeWidth={1.5} />
          </span>
          <p className="mt-3 text-sm font-medium text-[var(--nr-text)]">No active offers right now</p>
          <p className="mt-1 max-w-xs text-xs text-[var(--nr-muted)]">
            Genuine promotions published for NextRide AI will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {promos.map((p) => (
            <div
              key={p.id}
              className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-[var(--nr-text)]">{p.title}</p>
                  {p.description && (
                    <p className="mt-0.5 text-xs text-[var(--nr-secondary)]">{p.description}</p>
                  )}
                </div>
                <span className="shrink-0 rounded-md border border-[#4cc38a]/30 bg-[#4cc38a]/12 px-2 py-0.5 font-mono text-xs font-medium text-[var(--nr-positive-text)]">
                  {p.code}
                </span>
              </div>
              <p className="mt-2 font-mono text-[11px] text-[var(--nr-muted)] tabular-nums">
                {p.discount_type === 'percent'
                  ? `${p.discount_value}% off${p.max_discount ? ` up to ₹${p.max_discount}` : ''}`
                  : `₹${p.discount_value} off`}
                {p.min_fare > 0 ? ` · Min fare ₹${p.min_fare}` : ''}
                {p.valid_until ? ` · Ends ${formatDateTime(p.valid_until)}` : ''}
              </p>
              {p.eligible_categories.length > 0 && (
                <p className="mt-1 text-[11px] text-[var(--nr-muted)]">
                  Applies to: {p.eligible_categories.join(', ')}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
