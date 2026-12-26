import { useNavigate } from 'react-router-dom'
import { Bike, Car, CarFront, Crown, Split, TrainFront } from 'lucide-react'
import { PassengerAppShell } from '../components/layout/PassengerAppShell'
import type { RideCategoryId } from '../types'

interface ServiceTile {
  title: string
  subtitle: string
  icon: typeof Car
  badge?: string
  dotColor?: string
  mode?: 'direct' | 'metro' | 'two_stage'
  category?: RideCategoryId
}

const JOURNEY_MODES: ServiceTile[] = [
  {
    title: 'Direct Ride',
    subtitle: 'Point-to-point pickup across Hyderabad',
    icon: Car,
    dotColor: '#3b82f6',
    mode: 'direct',
  },
  {
    title: 'Metro + Ride',
    subtitle: 'First-mile, Hyderabad Metro and last-mile',
    icon: TrainFront,
    badge: 'Multimodal',
    dotColor: '#4cc38a',
    mode: 'metro',
  },
  {
    title: 'Two-Stage Ride',
    subtitle: 'Split outer-corridor trips with dual confirmation',
    icon: Split,
    badge: 'Outer corridors',
    dotColor: '#a78bfa',
    mode: 'two_stage',
  },
]

const VEHICLE_CLASSES: ServiceTile[] = [
  {
    title: 'Bike',
    subtitle: 'Solo ride · 1 seat',
    icon: Bike,
    category: 'bike',
  },
  {
    title: 'Auto',
    subtitle: 'Three-wheeler · 3 seats',
    icon: CarFront,
    category: 'auto',
  },
  {
    title: 'Economy',
    subtitle: 'Hatchback or sedan · 4 seats',
    icon: Car,
    category: 'economy',
  },
  {
    title: 'Premium',
    subtitle: 'Spacious sedan · 4 seats',
    icon: Crown,
    category: 'premium',
  },
]

export function ServicesPage() {
  const navigate = useNavigate()

  const go = (tile: ServiceTile) => {
    const params = new URLSearchParams()
    if (tile.mode && tile.mode !== 'direct') params.set('mode', tile.mode)
    if (tile.category) params.set('category', tile.category)
    const qs = params.toString()
    navigate(`/ride${qs ? `?${qs}` : ''}`)
  }

  return (
    <PassengerAppShell>
      <div className="mx-auto max-w-4xl px-4 pt-6 sm:px-6 md:pt-10 lg:px-8">
        <div className="mb-8">
          <h1 className="text-3xl font-medium tracking-tight text-[#ededed]">Services</h1>
          <p className="mt-1.5 text-sm text-[#a1a1a6]">Go anywhere, your way</p>
        </div>

        {/* Journey modes (tight, balanced rows — no oversized empty card gaps) */}
        <section>
          <h2 className="mb-3 text-xs font-medium text-[#85858b]">Journey modes</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {JOURNEY_MODES.map((tile) => {
              const Icon = tile.icon
              return (
                <button
                  key={tile.title}
                  type="button"
                  onClick={() => go(tile)}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#19191b] p-5 text-left transition-colors hover:border-white/20 hover:bg-[#232325]"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-white/[0.06] bg-[#232325] text-[#ededed]">
                      <Icon className="h-[18px] w-[18px]" strokeWidth={1.5} />
                    </span>
                    {tile.badge && (
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#141415] px-2 py-0.5 text-xs text-[#a1a1a6]">
                        {tile.dotColor && (
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: tile.dotColor }}
                          />
                        )}
                        {tile.badge}
                      </span>
                    )}
                  </div>
                  <div>
                    <p className="text-base font-medium text-[#ededed]">{tile.title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#85858b]">{tile.subtitle}</p>
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        {/* Vehicle categories */}
        <section className="mt-8">
          <h2 className="mb-3 text-xs font-medium text-[#85858b]">Vehicle categories</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {VEHICLE_CLASSES.map((tile) => {
              const Icon = tile.icon
              return (
                <button
                  key={tile.title}
                  type="button"
                  onClick={() => go(tile)}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#19191b] p-4 text-left transition-colors hover:border-white/20 hover:bg-[#232325]"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-[8px] border border-white/[0.06] bg-[#232325] text-[#a1a1a6]">
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.5} />
                  </span>
                  <div>
                    <p className="text-sm font-medium text-[#ededed]">{tile.title}</p>
                    <p className="mt-0.5 text-xs text-[#85858b]">{tile.subtitle}</p>
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        <p className="mt-8 rounded-xl border border-white/[0.08] bg-[#19191b] px-4 py-3 text-xs leading-relaxed text-[#85858b]">
          NextRide AI currently operates across Hyderabad and selected outer corridors. Fares,
          pickup ETAs, metro travel times, and split-route demand scores are prototype estimates.
        </p>
      </div>
    </PassengerAppShell>
  )
}
