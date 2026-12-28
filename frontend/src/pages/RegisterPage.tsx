import React, { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Car, Mail, Phone, User } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type { DriverVehicleType, UserRole } from '../types'

const DRIVER_VEHICLE_OPTIONS: Array<{ id: DriverVehicleType; label: string; group: string }> = [
  { id: 'bike', label: 'Bike', group: 'Passenger' },
  { id: 'scooter', label: 'Scooter', group: 'Passenger' },
  { id: 'auto', label: 'Auto', group: 'Passenger' },
  { id: 'auto_priority', label: 'Auto Priority', group: 'Passenger' },
  { id: 'economy', label: 'Economy AC', group: 'Passenger' },
  { id: 'economy_non_ac', label: 'Economy Non-AC', group: 'Passenger' },
  { id: 'sedan', label: 'Sedan', group: 'Passenger' },
  { id: 'premium', label: 'Premier', group: 'Passenger' },
  { id: 'xl', label: 'XL', group: 'Passenger' },
  { id: 'suv', label: 'SUV', group: 'Passenger' },
  { id: 'parcel_bike', label: 'Parcel Bike', group: 'Parcel only' },
  { id: 'parcel_scooter', label: 'Parcel Scooter', group: 'Parcel only' },
  { id: 'parcel_auto', label: 'Parcel Auto', group: 'Parcel only' },
]
import { Input } from '../components/common/Input'
import { Button } from '../components/common/Button'
import { StatusBanner } from '../components/common/Feedback'
import { PasswordStrengthField } from '../components/auth/PasswordStrengthField'
import { assessPasswordStrength } from '../utils/passwordStrength'

export function RegisterPage() {
  const [searchParams] = useSearchParams()
  const initialRole: UserRole =
    searchParams.get('role') === 'driver' ? 'driver' : 'passenger'

  const [role, setRole] = useState<UserRole>(initialRole)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [vehicleType, setVehicleType] = useState<DriverVehicleType>('economy')
  const [vehicleModel, setVehicleModel] = useState('')
  const [vehiclePlate, setVehiclePlate] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [pwShake, setPwShake] = useState(0)

  const { register } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    const pwAssessment = assessPasswordStrength(password)
    if (!pwAssessment.meetsPolicy) {
      setErrorMsg(pwAssessment.guidance)
      setPwShake((n) => n + 1)
      return
    }
    if (role === 'driver' && (!vehicleModel.trim() || !vehiclePlate.trim())) {
      setErrorMsg('Provide your vehicle model and license plate number')
      return
    }

    setSubmitting(true)
    try {
      const user = await register({
        role,
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
        ...(role === 'driver'
          ? {
              vehicle_type: vehicleType,
              vehicle_model: vehicleModel.trim(),
              vehicle_plate: vehiclePlate.trim().toUpperCase(),
            }
          : {}),
      })
      showToast('Account created', 'success')
      navigate(user.role === 'driver' ? '/driver' : '/ride', { replace: true })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to register account')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100vh-120px)] max-w-md items-center px-4 py-10">
      <div className="w-full rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-card)] p-6">
        <h1 className="text-2xl font-medium tracking-tight text-[var(--nr-text)]">Create your account</h1>
        <p className="mt-1.5 text-sm text-[var(--nr-secondary)]">
          Join NextRide AI as a passenger or driver partner
        </p>

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-[10px] border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] p-1">
          <button
            type="button"
            onClick={() => {
              setRole('passenger')
              setErrorMsg(null)
            }}
            className={`flex h-9 items-center justify-center gap-2 rounded-[8px] text-sm font-medium transition-colors ${
              role === 'passenger'
                ? 'bg-[var(--nr-raised)] text-[var(--nr-text)] shadow-[inset_0_1px_0_var(--nr-raised-inset)]'
                : 'text-[var(--nr-muted)] hover:text-[var(--nr-text)]'
            }`}
          >
            <User className="h-4 w-4" strokeWidth={1.5} />
            Passenger
          </button>
          <button
            type="button"
            onClick={() => {
              setRole('driver')
              setErrorMsg(null)
            }}
            className={`flex h-9 items-center justify-center gap-2 rounded-[8px] text-sm font-medium transition-colors ${
              role === 'driver'
                ? 'bg-[var(--nr-raised)] text-[var(--nr-text)] shadow-[inset_0_1px_0_var(--nr-raised-inset)]'
                : 'text-[var(--nr-muted)] hover:text-[var(--nr-text)]'
            }`}
          >
            <Car className="h-4 w-4" strokeWidth={1.5} />
            Driver
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <Input
            label="Full name"
            type="text"
            placeholder="Ananya Rao"
            value={name}
            onChange={(e) => setName(e.target.value)}
            leftIcon={<User className="h-4 w-4" strokeWidth={1.5} />}
            required
          />
          <Input
            label="Email address"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            leftIcon={<Mail className="h-4 w-4" strokeWidth={1.5} />}
            required
          />
          <Input
            label="Phone number"
            type="tel"
            placeholder="+91 98765 43210"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            leftIcon={<Phone className="h-4 w-4" strokeWidth={1.5} />}
            required
          />
          <PasswordStrengthField
            label="Password"
            placeholder="Create a strong password"
            value={password}
            onChange={(next) => {
              setPassword(next)
              if (errorMsg) setErrorMsg(null)
            }}
            shakeTrigger={pwShake}
            disabled={submitting}
          />

          {role === 'driver' && (
            <div className="space-y-3 border-t border-[var(--nr-border-subtle)] pt-4">
              <div>
                <label
                  htmlFor="driver-vehicle-type"
                  className="mb-2 block text-sm font-medium text-[var(--nr-text)]"
                >
                  Vehicle category
                </label>
                <select
                  id="driver-vehicle-type"
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as DriverVehicleType)}
                  className="h-11 w-full rounded-[10px] border border-[var(--nr-border-mid)] bg-[var(--nr-bg)] px-3 text-sm text-[var(--nr-text)] focus:border-[var(--nr-border-focus)] focus:outline-none"
                >
                  <optgroup label="Passenger rides">
                    {DRIVER_VEHICLE_OPTIONS.filter((v) => v.group === 'Passenger').map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Parcel delivery only">
                    {DRIVER_VEHICLE_OPTIONS.filter((v) => v.group === 'Parcel only').map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
              <Input
                label="Vehicle model"
                type="text"
                placeholder="Maruti Dzire / Bajaj RE"
                value={vehicleModel}
                onChange={(e) => setVehicleModel(e.target.value)}
                required
              />
              <Input
                label="License plate"
                type="text"
                placeholder="TS-09-AB-1234"
                value={vehiclePlate}
                onChange={(e) => setVehiclePlate(e.target.value)}
                required
              />
            </div>
          )}

          {errorMsg && <StatusBanner variant="warning">{errorMsg}</StatusBanner>}

          <Button type="submit" size="lg" fullWidth loading={submitting}>
            Create {role === 'driver' ? 'driver' : 'passenger'} account
          </Button>
        </form>

        <p className="mt-5 text-center text-sm text-[var(--nr-muted)]">
          Already have an account?{' '}
          <Link
            to={`/login?role=${role}`}
            className="font-medium text-[var(--nr-text)] underline underline-offset-4"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}
