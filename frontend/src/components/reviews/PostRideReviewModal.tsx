import { useEffect, useState } from 'react'
import { Star } from 'lucide-react'
import { reviewApi } from '../../services/aiApi'
import type { AILanguage, EligibleReviewRide, RideReview } from '../../types/ai'
import { AI_I18N } from '../../utils/aiI18n'
import { formatCategoryLabel, formatCurrency } from '../../utils/format'
import { Button } from '../common/Button'
import { Modal, StatusBanner } from '../common/Feedback'

const DISMISSED_KEY = 'nextride_dismissed_reviews'
const SKIPPED_KEY = 'nextride_skipped_reviews'

export function getDismissedReviewIds(): string[] {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function markReviewDismissed(bookingId: string): void {
  try {
    const prev = getDismissedReviewIds()
    if (!prev.includes(bookingId)) {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify([...prev.slice(-49), bookingId]))
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getSkippedReviewIds(): string[] {
  try {
    const raw = sessionStorage.getItem(SKIPPED_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function markReviewSkipped(bookingId: string): void {
  try {
    const prev = getSkippedReviewIds()
    if (!prev.includes(bookingId)) {
      sessionStorage.setItem(SKIPPED_KEY, JSON.stringify([...prev.slice(-49), bookingId]))
    }
  } catch {
    // Ignore storage errors
  }
}

export function PostRideReviewModal({
  open,
  ride,
  language = 'en',
  source = 'modal',
  onClose,
  onSkip,
  onDismiss,
  onSubmitted,
}: {
  open: boolean
  ride: EligibleReviewRide | null
  language?: AILanguage
  source?: 'modal' | 'activity' | 'chat_confirmed'
  onClose: () => void
  onSkip?: (bookingId: string) => void
  onDismiss?: (bookingId: string) => void
  onSubmitted?: (review: RideReview) => void
}) {
  const t = AI_I18N[language]
  const [rating, setRating] = useState<number>(0)
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setRating(0)
      setComment('')
      setErrorMsg(null)
    }
  }, [open, ride?.booking_id])

  if (!ride) return null

  const handleSubmit = async () => {
    if (rating < 1 || rating > 5) {
      setErrorMsg('Please select a star rating between 1 and 5.')
      return
    }
    setSubmitting(true)
    setErrorMsg(null)
    try {
      const res = await reviewApi.submit({
        booking_id: ride.booking_id,
        rating,
        comment: comment.trim() || undefined,
        source,
      })
      onSubmitted?.(res.review)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit review.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t.reviewTitle}>
      <div className="space-y-4">
        <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-[var(--nr-muted)] tabular-nums">
              {ride.booking_code}
            </span>
            {ride.fare_final != null && (
              <span className="font-mono text-xs font-medium text-[var(--nr-text)] tabular-nums">
                {formatCurrency(ride.fare_final, ride.currency)}
              </span>
            )}
          </div>
          <p className="mt-1 font-medium text-[var(--nr-text)]">{ride.destination_address}</p>
          <p className="mt-0.5 text-xs text-[var(--nr-secondary)]">
            {formatCategoryLabel(ride.category)}
            {ride.driver_name ? ` · ${ride.driver_name}` : ''}
            {ride.vehicle_plate ? ` · ${ride.vehicle_plate}` : ''}
          </p>
        </div>

        <p className="text-xs text-[var(--nr-muted)]">{t.reviewSubtitle}</p>

        {/* Explicit 1–5 star rating picker */}
        <div className="flex items-center justify-center gap-2 py-1" role="radiogroup" aria-label="Star rating">
          {[1, 2, 3, 4, 5].map((value) => {
            const active = value <= rating
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={rating === value}
                aria-label={`${value} ${value === 1 ? 'star' : 'stars'}`}
                onClick={() => {
                  setRating(value)
                  setErrorMsg(null)
                }}
                className={`flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${
                  active
                    ? 'border-[#e5a93b]/60 bg-[#e5a93b]/15 text-[var(--nr-warning-text)]'
                    : 'border-[var(--nr-border)] bg-[var(--nr-raised)] text-[var(--nr-muted)] hover:text-[var(--nr-text)]'
                }`}
              >
                <Star
                  className={`h-5 w-5 ${active ? 'fill-[#e5a93b]' : ''}`}
                  strokeWidth={1.6}
                />
              </button>
            )
          })}
        </div>

        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value.slice(0, 600))}
          placeholder={t.reviewCommentPlaceholder}
          rows={3}
          aria-label="Review comment"
          className="w-full resize-none rounded-xl border border-[var(--nr-border-mid)] bg-[var(--nr-bg)] px-3.5 py-2.5 text-sm text-[var(--nr-text)] placeholder:text-[var(--nr-placeholder)] focus:border-[var(--nr-border-focus)] focus:outline-none"
        />

        {errorMsg && <StatusBanner variant="warning">{errorMsg}</StatusBanner>}

        <div className="flex flex-col gap-2">
          <Button
            fullWidth
            loading={submitting}
            disabled={submitting || rating === 0}
            onClick={() => void handleSubmit()}
          >
            {t.reviewSubmit}
          </Button>
          <div className="flex items-center justify-between gap-2">
            {onSkip && (
              <button
                type="button"
                onClick={() => onSkip(ride.booking_id)}
                className="flex-1 rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] py-2 text-xs font-medium text-[var(--nr-secondary)] transition-colors hover:text-[var(--nr-text)]"
              >
                {t.reviewSkip}
              </button>
            )}
            {onDismiss && (
              <button
                type="button"
                onClick={() => onDismiss(ride.booking_id)}
                className="flex-1 rounded-[8px] border border-[var(--nr-border-subtle)] py-2 text-xs font-medium text-[var(--nr-muted)] transition-colors hover:text-[var(--nr-text)]"
              >
                {t.reviewDismiss}
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
