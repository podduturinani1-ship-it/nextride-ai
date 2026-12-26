import { Bike, Car, CarFront, Crown, Users } from 'lucide-react'
import type { RideCategoryId, RideEstimateCategory } from '../../types'
import { formatCurrency, formatDuration } from '../../utils/format'

function CategoryIcon({ id, active }: { id: RideCategoryId; active: boolean }) {
  const cls = `h-6 w-6 ${active ? 'text-neutral-950' : 'text-neutral-700'}`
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
          ? 'border-neutral-950 bg-neutral-50 ring-1 ring-neutral-950'
          : 'border-neutral-200 bg-white hover:border-neutral-400 hover:bg-neutral-50/50'
      }`}
    >
      <div
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
          selected ? 'bg-white shadow-sm ring-1 ring-neutral-200' : 'bg-neutral-100'
        }`}
      >
        <CategoryIcon id={category.id} active={selected} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-[15px] font-semibold text-neutral-950">{category.name}</span>
          <span className="inline-flex items-center gap-0.5 text-xs text-neutral-500">
            <Users className="h-3 w-3" />
            {category.capacity}
          </span>
        </div>
        <p className="mt-0.5 truncate text-xs text-neutral-500">{category.description}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-neutral-600">
          <span>
            {category.eta_min}-{category.eta_max} min pickup
          </span>
          <span className="text-neutral-300">•</span>
          <span>{formatDuration(category.duration_min)} trip</span>
          {category.online_drivers_count > 0 ? (
            <>
              <span className="text-neutral-300">•</span>
              <span className="text-emerald-700">
                {category.online_drivers_count} online
              </span>
            </>
          ) : (
            <>
              <span className="text-neutral-300">•</span>
              <span className="text-amber-700">No drivers online</span>
            </>
          )}
        </div>
      </div>

      <div className="shrink-0 text-right">
        <p className="text-base font-bold text-neutral-950">
          {formatCurrency(category.estimated_fare, category.currency)}
        </p>
        <p className="text-[10px] text-neutral-400">Est. fare</p>
      </div>
    </button>
  )
}
