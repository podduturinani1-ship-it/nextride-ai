import React, { useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Mail, Lock, Car, User } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type { UserRole } from '../types'
import { Input } from '../components/common/Input'
import { Button } from '../components/common/Button'
import { StatusBanner } from '../components/common/Feedback'

export function LoginPage() {
  const [searchParams] = useSearchParams()
  const initialRole: UserRole =
    searchParams.get('role') === 'driver' ? 'driver' : 'passenger'

  const [role, setRole] = useState<UserRole>(initialRole)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { login } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const state = (location.state as { from?: string; pendingBooking?: unknown } | null) || null
  const from = state?.from

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    if (!email.trim() || !password) {
      setErrorMsg('Enter both your email and password')
      return
    }
    setSubmitting(true)
    try {
      const user = await login(email.trim(), password, role)
      showToast(`Signed in as ${user.name.split(' ')[0]}`, 'success')
      if (from && user.role === 'passenger') {
        navigate(from, { replace: true, state: { pendingBooking: state?.pendingBooking } })
      } else {
        navigate(user.role === 'driver' ? '/driver' : '/ride', { replace: true })
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in')
    } finally {
      setSubmitting(false)
    }
  }

  const fillDemo = (targetRole: UserRole) => {
    setRole(targetRole)
    setErrorMsg(null)
    if (targetRole === 'passenger') {
      setEmail('passenger@nextride.demo')
      setPassword('DemoPass123')
    } else {
      setEmail('driver@nextride.demo')
      setPassword('DemoDriver123')
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100vh-120px)] max-w-md items-center px-4 py-10">
      <div className="w-full rounded-2xl border border-white/[0.08] bg-[#19191b] p-6">
        <h1 className="text-2xl font-medium tracking-tight text-[#ededed]">
          Sign in to NextRide AI
        </h1>
        <p className="mt-1.5 text-sm text-[#a1a1a6]">Choose your account type to continue</p>

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-[10px] border border-white/[0.06] bg-[#141415] p-1">
          <button
            type="button"
            onClick={() => {
              setRole('passenger')
              setErrorMsg(null)
            }}
            className={`flex h-9 items-center justify-center gap-2 rounded-[8px] text-sm font-medium transition-colors ${
              role === 'passenger'
                ? 'bg-[#232325] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                : 'text-[#85858b] hover:text-[#ededed]'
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
                ? 'bg-[#232325] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                : 'text-[#85858b] hover:text-[#ededed]'
            }`}
          >
            <Car className="h-4 w-4" strokeWidth={1.5} />
            Driver
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <Input
            label="Email address"
            type="email"
            placeholder={role === 'driver' ? 'driver@nextride.demo' : 'you@example.com'}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            leftIcon={<Mail className="h-4 w-4" strokeWidth={1.5} />}
            required
          />
          <Input
            label="Password"
            type="password"
            placeholder="Enter password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            leftIcon={<Lock className="h-4 w-4" strokeWidth={1.5} />}
            required
          />

          {errorMsg && <StatusBanner variant="warning">{errorMsg}</StatusBanner>}

          <Button type="submit" size="lg" fullWidth loading={submitting}>
            Sign in as {role === 'driver' ? 'Driver' : 'Passenger'}
          </Button>
        </form>

        <div className="mt-5 rounded-xl border border-dashed border-white/[0.1] bg-[#141415] p-3.5">
          <p className="text-xs font-medium text-[#85858b]">Quick demo accounts</p>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => fillDemo('passenger')}
              className="h-9 rounded-[8px] border border-white/[0.08] bg-[#232325] px-2.5 text-xs font-medium text-[#ededed] transition-colors hover:bg-[#2c2c30]"
            >
              Fill Passenger
            </button>
            <button
              type="button"
              onClick={() => fillDemo('driver')}
              className="h-9 rounded-[8px] border border-white/[0.08] bg-[#232325] px-2.5 text-xs font-medium text-[#ededed] transition-colors hover:bg-[#2c2c30]"
            >
              Fill Economy Driver
            </button>
          </div>
        </div>

        <p className="mt-5 text-center text-sm text-[#85858b]">
          New to NextRide AI?{' '}
          <Link
            to={`/register?role=${role}`}
            className="font-medium text-[#ededed] underline underline-offset-4"
          >
            Create an account
          </Link>
        </p>
      </div>
    </div>
  )
}
