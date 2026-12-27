import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Bookmark,
  ChevronRight,
  HelpCircle,
  LogOut,
  MapPin,
  Plus,
  Settings,
  Shield,
  Trash2,
  User,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { passengerApi } from '../services/rideApi'
import type { LocationPoint, PassengerUser } from '../types'
import { Button } from '../components/common/Button'
import { Input } from '../components/common/Input'
import { Modal } from '../components/common/Feedback'
import { LocationInput } from '../components/booking/LocationInput'
import { PassengerAppShell } from '../components/layout/PassengerAppShell'

export function AccountPage() {
  const { user, logout, updateLocalUser } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const passenger = user as PassengerUser

  const [name, setName] = useState(passenger.name)
  const [phone, setPhone] = useState(passenger.phone)
  const [saving, setSaving] = useState(false)

  const [locLabel, setLocLabel] = useState('')
  const [locPoint, setLocPoint] = useState<LocationPoint | null>(null)
  const [addingLoc, setAddingLoc] = useState(false)

  const [activeModal, setActiveModal] = useState<'profile' | 'help' | 'safety' | 'settings' | null>(
    null
  )

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const res = await passengerApi.updateProfile({ name: name.trim(), phone: phone.trim() })
      updateLocalUser(res.user)
      showToast('Profile updated', 'success')
      setActiveModal(null)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update profile', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!locLabel.trim() || !locPoint) {
      showToast('Enter a label and pick a location in Hyderabad', 'error')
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
      showToast('Saved place added', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save location', 'error')
    } finally {
      setAddingLoc(false)
    }
  }

  const handleDeleteLocation = async (locId: string) => {
    try {
      const res = await passengerApi.deleteSavedLocation(locId)
      updateLocalUser({ ...passenger, saved_locations: res.saved_locations })
      showToast('Location removed', 'info')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to remove location', 'error')
    }
  }

  const handleLogout = () => {
    logout()
    showToast('Signed out', 'info')
    navigate('/')
  }

  return (
    <PassengerAppShell>
      <div className="mx-auto max-w-3xl space-y-6 px-4 pt-6 sm:px-6 md:pt-10 lg:px-8">
        {/* Profile Header */}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="truncate text-3xl font-medium tracking-tight text-[var(--nr-text)]">
              {passenger.name}
            </h1>
            <p className="mt-1 truncate text-sm text-[var(--nr-muted)]">{passenger.email}</p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal('profile')}
            aria-label="Edit profile"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)] text-xl font-medium text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-raised)]"
          >
            {passenger.name.charAt(0).toUpperCase()}
          </button>
        </div>

        {/* 2x2 Action Tiles */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setActiveModal('help')}
            className="flex h-14 items-center gap-3 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)] px-4 text-left transition-colors hover:bg-[var(--nr-raised)]"
          >
            <HelpCircle className="h-[18px] w-[18px] text-[var(--nr-secondary)]" strokeWidth={1.5} />
            <span className="text-sm font-medium text-[var(--nr-text)]">Help</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveModal('safety')}
            className="flex h-14 items-center gap-3 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)] px-4 text-left transition-colors hover:bg-[var(--nr-raised)]"
          >
            <Shield className="h-[18px] w-[18px] text-[var(--nr-secondary)]" strokeWidth={1.5} />
            <span className="text-sm font-medium text-[var(--nr-text)]">Safety</span>
          </button>
          <Link
            to="/activity"
            className="flex h-14 items-center gap-3 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)] px-4 text-left transition-colors hover:bg-[var(--nr-raised)]"
          >
            <Bookmark className="h-[18px] w-[18px] text-[var(--nr-secondary)]" strokeWidth={1.5} />
            <span className="text-sm font-medium text-[var(--nr-text)]">Activity</span>
          </Link>
          <button
            type="button"
            onClick={() => setActiveModal('settings')}
            className="flex h-14 items-center gap-3 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)] px-4 text-left transition-colors hover:bg-[var(--nr-raised)]"
          >
            <Settings className="h-[18px] w-[18px] text-[var(--nr-secondary)]" strokeWidth={1.5} />
            <span className="text-sm font-medium text-[var(--nr-text)]">Settings</span>
          </button>
        </div>

        {/* Saved Places */}
        <section className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-5">
          <div>
            <h2 className="flex items-center gap-2 text-base font-medium text-[var(--nr-text)]">
              <MapPin className="h-[18px] w-[18px] text-[var(--nr-secondary)]" strokeWidth={1.5} />
              Saved places
            </h2>
            <p className="mt-1 text-xs text-[var(--nr-muted)]">
              Shortcuts appear on Home and inside Plan your ride
            </p>
          </div>

          <div className="mt-4 space-y-2">
            {passenger.saved_locations.length === 0 ? (
              <p className="rounded-[10px] border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] px-4 py-3 text-sm text-[var(--nr-muted)]">
                No saved places yet. Add Home, Work, or College below.
              </p>
            ) : (
              passenger.saved_locations.map((loc) => (
                <div
                  key={loc.id}
                  className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] px-4 py-3"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nr-muted)]" strokeWidth={1.5} />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--nr-text)]">{loc.label}</p>
                      <p className="truncate text-xs text-[var(--nr-muted)]">{loc.address}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteLocation(loc.id)}
                    className="rounded-[8px] p-2 text-[var(--nr-muted)] transition-colors hover:bg-[#e5484d]/10 hover:text-[var(--nr-negative-text)]"
                    aria-label={`Delete ${loc.label}`}
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleAddLocation}
            className="mt-5 space-y-3 border-t border-[var(--nr-border-subtle)] pt-5"
          >
            <Input
              label="Label"
              placeholder="Home, Work, College"
              value={locLabel}
              onChange={(e) => setLocLabel(e.target.value)}
              required
            />
            <LocationInput
              label="Address"
              placeholder="Search in Hyderabad"
              value={locPoint}
              onChange={setLocPoint}
              markerVariant="pickup"
            />
            <Button type="submit" variant="secondary" loading={addingLoc}>
              <Plus className="h-4 w-4" strokeWidth={1.5} />
              Add saved place
            </Button>
          </form>
        </section>

        {/* Account Actions */}
        <section className="overflow-hidden rounded-xl border border-[var(--nr-border)] bg-[var(--nr-card)]">
          <button
            type="button"
            onClick={() => setActiveModal('profile')}
            className="flex h-12 w-full items-center justify-between px-4 text-left transition-colors hover:bg-[var(--nr-raised)]"
          >
            <span className="flex items-center gap-3 text-sm font-medium text-[var(--nr-text)]">
              <User className="h-4 w-4 text-[var(--nr-muted)]" strokeWidth={1.5} />
              Edit profile details
            </span>
            <ChevronRight className="h-4 w-4 text-[var(--nr-muted)]" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="flex h-12 w-full items-center justify-between border-t border-[var(--nr-border-subtle)] px-4 text-left transition-colors hover:bg-[#e5484d]/[0.08]"
          >
            <span className="flex items-center gap-3 text-sm font-medium text-[var(--nr-negative-text)]">
              <LogOut className="h-4 w-4" strokeWidth={1.5} />
              Log out
            </span>
            <ChevronRight className="h-4 w-4 text-[var(--nr-muted)]" strokeWidth={1.5} />
          </button>
        </section>
      </div>

      <Modal
        open={activeModal === 'profile'}
        onClose={() => setActiveModal(null)}
        title="Profile details"
      >
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <Input
            label="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            leftIcon={<User className="h-4 w-4" strokeWidth={1.5} />}
            required
          />
          <Input
            label="Phone number"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
          <Button type="submit" fullWidth loading={saving}>
            Save changes
          </Button>
        </form>
      </Modal>

      <Modal open={activeModal === 'help'} onClose={() => setActiveModal(null)} title="Help">
        <div className="space-y-3 text-sm leading-relaxed text-[var(--nr-secondary)]">
          <p>
            NextRide AI is an academic ride-hailing prototype covering Hyderabad and selected outer
            corridors.
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-xs">
            <li>Direct Ride handles standard point-to-point trips across Hyderabad</li>
            <li>Metro + Ride combines first-mile pickup, Hyderabad Metro, and last-mile drop-off</li>
            <li>Two-Stage Ride coordinates split outer-corridor trips with dual driver acceptance</li>
            <li>Fares, ETAs, metro times, and demand scores are prototype estimates</li>
          </ul>
        </div>
      </Modal>

      <Modal open={activeModal === 'safety'} onClose={() => setActiveModal(null)} title="Safety">
        <div className="space-y-3 text-sm leading-relaxed text-[var(--nr-secondary)]">
          <p className="font-medium text-[var(--nr-text)]">Built-in trip safeguards</p>
          <ul className="list-disc space-y-1.5 pl-5 text-xs">
            <li>Two-Stage journeys confirm only after both drivers explicitly accept</li>
            <li>No passenger drop-off is permitted at a transfer hub without a confirmed continuation</li>
            <li>Contact details are masked during matching and isolated by role</li>
            <li>Metro GPS sharing requires permission and provides manual arrival fallback</li>
          </ul>
        </div>
      </Modal>

      <Modal
        open={activeModal === 'settings'}
        onClose={() => setActiveModal(null)}
        title="Settings"
      >
        <div className="space-y-3 text-sm text-[var(--nr-secondary)]">
          <div className="rounded-[10px] border border-[var(--nr-border)] bg-[var(--nr-raised)] p-3.5">
            <p className="font-medium text-[var(--nr-text)]">Appearance</p>
            <p className="mt-1 text-xs">Graphite dark mode is active across NextRide AI</p>
          </div>
          <div className="rounded-[10px] border border-[var(--nr-border)] bg-[var(--nr-raised)] p-3.5">
            <p className="font-medium text-[var(--nr-text)]">Service area</p>
            <p className="mt-1 text-xs font-mono tabular-nums">
              Greater Hyderabad · 65 km radius
            </p>
          </div>
        </div>
      </Modal>
    </PassengerAppShell>
  )
}
