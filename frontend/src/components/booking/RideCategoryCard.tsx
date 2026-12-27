import { Bike, Car, CarFront, Crown, Users } from 'lucide-react'
import type { RideCategoryId, RideEstimateCategory } from '../../types'
import { formatCurrency, formatDuration } from '../../utils/format'

function CategoryIcon({ id, active }: { id: RideCategoryId; active: boolean }) {
  const cls = `h-6 w-6 ${active ? 'text-[var(--nr-text)]' : 'text-[var(--nr-secondary)]'}`
  switch (id) {
    case 'bike':
      return <Bike className={cls} />
    case 'auto':
      return <CarFront className={cls} />
    case 'economy':
      return <Car className={cls} />
    case 'premium':
      return <Crown className={cls} />
  }
}

export function RideCategoryCard({
  category,
  selected,
  onSelect,
}: {
  category: RideEstimateCategory
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-center gap-3.5 rounded-xl border p-3.5 text-left transition-all ${
        selected
          ? 'border-neutral-950 bg-[var(--nr-bg)] ring-1 ring-[var(--nr-accent)]'
          : 'border-[var(--nr-border)] bg-[var(--nr-card)] hover:border-[var(--nr-border-strong)] hover:bg-[var(--nr-bg)]/50'
      }`}
    >
      <div
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
          selected ? 'bg-white shadow-sm ring-1 ring-neutral-200' : 'bg-[var(--nr-raised)]'
        }`}
      >
        <CategoryIcon id={category.id} active={selected} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-[15px] font-semibold text-[var(--nr-text)]">{category.name}</span>
          <span className="inline-flex items-center gap-0.5 text-xs text-[var(--nr-muted)]">
            <Users className="h-3 w-3" />
            {category.capacity}
          </span>
        </div>
        <p className="mt-0.5 truncate text-xs text-[var(--nr-muted)]">{category.description}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-[var(--nr-secondary)]">
          <span>~{formatDuration(category.duration_min)} est. trip</span>
          {category.online_drivers_count > 0 ? (
            <>
              <span className="text-neutral-300">•</span>
              <span className="text-emerald-700">
                {category.online_drivers_count} nearby
              </span>
            </>
          ) : (
            <>
              <span className="text-neutral-300">•</span>
              <span className="text-amber-700">No drivers nearby</span>
            </>
          )}
        </div>
      </div>

      <div className="shrink-0 text-right">
        <p className="text-base font-bold text-[var(--nr-text)]">
          {formatCurrency(category.estimated_fare, category.currency)}
        </p>
        <p className="text-[10px] text-[var(--nr-muted)]">Est. fare</p>
      </div>
    </button>
  )
}
