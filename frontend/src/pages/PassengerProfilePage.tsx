import React, { useState } from 'react'
import { Bookmark, MapPin, Plus, Trash2, User } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { passengerApi } from '../services/rideApi'
import type { LocationPoint, PassengerUser } from '../types'
import { Button } from '../components/common/Button'
import { Input } from '../components/common/Input'
import { LocationInput } from '../components/booking/LocationInput'

export function PassengerProfilePage() {
  const { user, updateLocalUser } = useAuth()
  const { showToast } = useToast()
  const passenger = user as PassengerUser

  const [name, setName] = useState(passenger.name)
  const [phone, setPhone] = useState(passenger.phone)
  const [saving, setSaving] = useState(false)

  const [locLabel, setLocLabel] = useState('')
  const [locPoint, setLocPoint] = useState<LocationPoint | null>(null)
  const [addingLoc, setAddingLoc] = useState(false)

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const res = await passengerApi.updateProfile({ name: name.trim(), phone: phone.trim() })
      updateLocalUser(res.user)
      showToast('Profile updated.', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update profile.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!locLabel.trim() || !locPoint) {
      showToast('Enter a label and pick a location from search.', 'error')
      return
    }
    setAddingLoc(true)
    try {
      const res = await passengerApi.addSavedLocation({
        label: locLabel.trim(),
        address: locPoint.address,
        lat: locPoint.lat,
        lng: locPoint.lng,
      })
      updateLocalUser({ ...passenger, saved_locations: res.saved_locations })
      setLocLabel('')
      setLocPoint(null)
      showToast('Saved location added.', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save location.', 'error')
    } finally {
      setAddingLoc(false)
    }
  }

  const handleDeleteLocation = async (locId: string) => {
    try {
      const res = await passengerApi.deleteSavedLocation(locId)
      updateLocalUser({ ...passenger, saved_locations: res.saved_locations })
      showToast('Location removed.', 'info')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to remove location.', 'error')
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--nr-text)] sm:text-3xl">
          Profile & saved places
        </h1>
        <p className="mt-1 text-sm text-[var(--nr-muted)]">
          Manage your account details and quick-access pickup/drop addresses.
        </p>
      </div>

      {/* Account info card */}
      <form
        onSubmit={handleSaveProfile}
        className="space-y-4 rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-6 shadow-sm"
      >
        <div className="flex items-center gap-3 pb-2">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-neutral-950 text-lg font-bold text-white">
            {passenger.name.charAt(0).toUpperCase()}
          </div>
          <div>
            <p className="font-semibold text-[var(--nr-text)]">{passenger.name}</p>
            <p className="text-xs text-[var(--nr-muted)]">{passenger.email}</p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            leftIcon={<User className="h-4 w-4" />}
            required
          />
          <Input
            label="Phone number"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
        </div>

        <div className="flex justify-end">
          <Button type="submit" loading={saving}>
            Save changes
          </Button>
        </div>
      </form>

      {/* Saved locations */}
      <div className="rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-6 shadow-sm">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--nr-text)]">
          <Bookmark className="h-5 w-5" />
          Saved locations
        </h2>
        <p className="mt-1 text-xs text-[var(--nr-muted)]">
          Shortcuts appear directly inside your ride booking panel.
        </p>

        <div className="mt-4 space-y-2.5">
          {passenger.saved_locations.length === 0 ? (
            <p className="rounded-xl bg-[var(--nr-bg)] px-4 py-3 text-sm text-[var(--nr-muted)]">
              No saved locations yet. Add Home, Campus, or Work below.
            </p>
          ) : (
            passenger.saved_locations.map((loc) => (
              <div
                key={loc.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--nr-border)] px-4 py-3"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nr-muted)]" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--nr-text)]">{loc.label}</p>
                    <p className="truncate text-xs text-[var(--nr-muted)]">{loc.address}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteLocation(loc.id)}
                  className="rounded-lg p-2 text-[var(--nr-muted)] transition hover:bg-red-50 hover:text-red-600"
                  aria-label={`Delete ${loc.label}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleAddLocation} className="mt-5 space-y-3 border-t border-neutral-100 pt-5">
          <Input
            label="Label"
            placeholder="e.g., Home, Work, College"
            value={locLabel}
            onChange={(e) => setLocLabel(e.target.value)}
            required
          />
          <LocationInput
            label="Address"
            placeholder="Search for an address"
            value={locPoint}
            onChange={setLocPoint}
            markerVariant="pickup"
          />
          <Button type="submit" variant="secondary" loading={addingLoc}>
            <Plus className="h-4 w-4" />
            Add saved location
          </Button>
        </form>
      </div>
    </div>
  )
}
