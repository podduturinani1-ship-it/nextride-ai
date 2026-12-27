import { Car, LogOut, MapPin, Phone, Star, User } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useDriver } from '../context/DriverContext'
import { describeDriverLocation, formatCategoryLabel, formatKolkataDate } from '../utils/format'
import { DriverStatusPill } from '../components/driver/DriverShell'
import { Button } from '../components/common/Button'

export function DriverAccountPage() {
  const { logout } = useAuth()
  const { driver, connectionStatus, gpsState, gpsVerifiedLocation, retryGps } = useDriver()
  const locFreshness = describeDriverLocation(gpsVerifiedLocation)

  const handleLogout = () => {
    logout()
    window.location.replace('/')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-3xl font-medium tracking-tight text-[#ededed]">
            {driver.name}
          </h1>
          <p className="mt-1 truncate text-sm text-[#85858b]">{driver.email}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <DriverStatusPill status={connectionStatus} />
            {typeof driver.rating === 'number' && (
              <span className="inline-flex items-center gap-1 rounded-[8px] border border-white/[0.08] bg-[#19191b] px-2.5 py-1 font-mono text-xs text-[#ededed] tabular-nums">
                <Star className="h-3.5 w-3.5 fill-[#e5a93b] text-[#e5a93b]" strokeWidth={1.5} />
                {driver.rating.toFixed(1)}
              </span>
            )}
          </div>
        </div>
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#19191b] text-xl font-medium text-[#ededed]">
          {driver.name.charAt(0).toUpperCase()}
        </div>
      </div>

      {/* Driver Profile */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#19191b]">
        <div className="flex items-center gap-2 border-b border-white/[0.06] px-5 py-3.5">
          <User className="h-4 w-4 text-[#a1a1a6]" strokeWidth={1.5} />
          <h2 className="text-sm font-medium text-[#ededed]">Driver profile</h2>
        </div>
        <dl className="divide-y divide-white/[0.06] text-sm">
          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <dt className="text-[#85858b]">Name</dt>
            <dd className="truncate font-medium text-[#ededed]">{driver.name}</dd>
          </div>
          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <dt className="text-[#85858b]">Email</dt>
            <dd className="truncate text-[#ededed]">{driver.email}</dd>
          </div>
          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <dt className="flex items-center gap-1.5 text-[#85858b]">
              <Phone className="h-3.5 w-3.5" strokeWidth={1.5} />
              Phone
            </dt>
            <dd className="font-mono text-[#ededed] tabular-nums">{driver.phone || '—'}</dd>
          </div>
          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <dt className="text-[#85858b]">Joined</dt>
            <dd className="font-mono text-[#ededed] tabular-nums">
              {formatKolkataDate(driver.created_at)}
            </dd>
          </div>
        </dl>
      </section>

      {/* Vehicle Details */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#19191b]">
        <div className="flex items-center gap-2 border-b border-white/[0.06] px-5 py-3.5">
          <Car className="h-4 w-4 text-[#a1a1a6]" strokeWidth={1.5} />
          <h2 className="text-sm font-medium text-[#ededed]">Vehicle</h2>
        </div>
        <dl className="divide-y divide-white/[0.06] text-sm">
          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <dt className="text-[#85858b]">Category</dt>
            <dd className="font-medium text-[#ededed]">
              {formatCategoryLabel(driver.vehicle_type)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <dt className="text-[#85858b]">Model</dt>
            <dd className="truncate text-[#ededed]">{driver.vehicle_model}</dd>
          </div>
          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <dt className="text-[#85858b]">Plate</dt>
            <dd className="font-mono text-[#ededed] tabular-nums">{driver.vehicle_plate}</dd>
          </div>
        </dl>
      </section>

      {/* Automatic Device GPS Status (no manual Update GPS or map positioning) */}
      <section className="rounded-xl border border-white/[0.08] bg-[#19191b] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-medium text-[#ededed]">
              <MapPin className="h-4 w-4 text-[#a1a1a6]" strokeWidth={1.5} />
              Device GPS
            </h2>
            <p className="mt-1 break-words text-xs text-[#a1a1a6]">
              {gpsVerifiedLocation
                ? `${gpsVerifiedLocation.label}${locFreshness ? ` · ${locFreshness.ageLabel}` : ''}`
                : gpsState === 'permission_required'
                  ? 'Location permission required. Enable Location in browser site settings.'
                  : gpsState === 'getting'
                    ? 'Acquiring device GPS fix…'
                    : 'No verified device GPS fix yet.'}
            </p>
          </div>
          {(gpsState === 'permission_required' || gpsState === 'unavailable') && (
            <Button variant="secondary" size="sm" onClick={retryGps} className="min-h-[40px]">
              Retry location
            </Button>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-white/[0.08] bg-[#19191b] p-5 text-xs leading-relaxed text-[#a1a1a6]">
        <p className="font-medium text-[#ededed]">Service details</p>
        <p className="mt-1.5">
          Greater Hyderabad operating area (65 km radius). Profile and vehicle edits are not
          available in the current API; contact the project administrator to update account details.
        </p>
      </section>

      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#19191b]">
        <button
          type="button"
          onClick={handleLogout}
          className="flex min-h-[48px] w-full items-center gap-3 px-5 text-left text-sm font-medium text-[#e5484d] transition-colors hover:bg-[#e5484d]/[0.08] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#e5484d]"
        >
          <LogOut className="h-4 w-4" strokeWidth={1.5} />
          Sign out
        </button>
      </section>
    </div>
  )
}
