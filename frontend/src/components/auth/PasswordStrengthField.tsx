import { useEffect, useId, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_RULES,
  SCRAMBLE_CHARS,
  assessPasswordStrength,
  generateStrongPassword,
  type PasswordStrengthResult,
} from '../../utils/passwordStrength'

interface PasswordStrengthFieldProps {
  value: string
  onChange: (next: string) => void
  label?: string
  placeholder?: string
  shakeTrigger?: number
  disabled?: boolean
}

const LEVEL_COLORS: Record<
  PasswordStrengthResult['level'],
  { main: string; hi: string; lo: string; ink: string }
> = {
  0: { main: '#6b6b73', hi: '#85858b', lo: '#48484f', ink: '#a1a1a6' },
  1: { main: '#e5484d', hi: '#ef6e72', lo: '#a63236', ink: '#f09b9e' },
  2: { main: '#e5a93b', hi: '#f0c063', lo: '#a8761c', ink: '#e5c17a' },
  3: { main: '#3b82f6', hi: '#60a5fa', lo: '#1d4ed8', ink: '#93c5fd' },
  4: { main: '#4cc38a', hi: '#6ed4a2', lo: '#247f54', ink: '#84d9ae' },
}

export function PasswordStrengthField({
  value,
  onChange,
  label = 'Password',
  placeholder = 'Create a strong password',
  shakeTrigger = 0,
  disabled = false,
}: PasswordStrengthFieldProps) {
  const uid = useId().replace(/[:]/g, '')
  const inputId = `nr-pw-${uid}`
  const statusId = `nr-pw-status-${uid}`

  const [revealed, setRevealed] = useState(false)
  const [focused, setFocused] = useState(false)
  const [scrambling, setScrambling] = useState(false)
  const [displayText, setDisplayText] = useState(value)
  const [celebrating, setCelebrating] = useState(false)
  const [shaking, setShaking] = useState(false)

  const prevLevelRef = useRef<number>(0)
  const scrambleTimerRef = useRef<number | null>(null)

  const strength = assessPasswordStrength(value)
  const palette =
    value.length === 0
      ? { main: '#52525a', hi: '#6b6b73', lo: '#38383f', ink: '#a1a1a6' }
      : strength.common
        ? LEVEL_COLORS[1]
        : LEVEL_COLORS[strength.level]

  const isLocked = strength.meetsPolicy
  const isStrong = strength.level === 4

  useEffect(() => {
    if (strength.level === 4 && prevLevelRef.current < 4) {
      setCelebrating(true)
      const timer = window.setTimeout(() => setCelebrating(false), 700)
      return () => window.clearTimeout(timer)
    }
    prevLevelRef.current = strength.level
  }, [strength.level])

  useEffect(() => {
    if (shakeTrigger === 0) return
    setShaking(true)
    const timer = window.setTimeout(() => setShaking(false), 380)
    return () => window.clearTimeout(timer)
  }, [shakeTrigger])

  useEffect(() => {
    if (!scrambling) setDisplayText(value)
  }, [value, scrambling])

  useEffect(() => {
    return () => {
      if (scrambleTimerRef.current) window.clearInterval(scrambleTimerRef.current)
    }
  }, [])

  const handleSuggestStrong = () => {
    if (disabled || scrambling) return
    const target = generateStrongPassword()
    onChange(target)
    setRevealed(true)

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    if (prefersReduced) {
      setDisplayText(target)
      return
    }

    setScrambling(true)
    let step = 0
    const total = target.length
    if (scrambleTimerRef.current) window.clearInterval(scrambleTimerRef.current)
    scrambleTimerRef.current = window.setInterval(() => {
      step += 2
      const settled = target.slice(0, step)
      const noise = target
        .slice(step)
        .split('')
        .map((ch) =>
          ch === '-' ? '-' : SCRAMBLE_CHARS[Math.floor(Math.random() * SCRAMBLE_CHARS.length)]
        )
        .join('')
      setDisplayText(settled + noise)
      if (step >= total) {
        if (scrambleTimerRef.current) window.clearInterval(scrambleTimerRef.current)
        setDisplayText(target)
        setScrambling(false)
      }
    }, 26)
  }

  return (
    <div className="w-full space-y-3">
      {/* Label + CSPRNG generator (plain RefreshCw icon instead of sparkle cliché) */}
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-sm font-medium text-[var(--nr-text)]">
          {label}
        </label>
        <button
          type="button"
          onClick={handleSuggestStrong}
          disabled={disabled || scrambling}
          className="inline-flex items-center gap-1.5 rounded-[8px] px-2 py-1 text-xs font-medium text-[var(--nr-secondary)] transition-colors hover:bg-[var(--nr-raised)] hover:text-[var(--nr-text)] disabled:opacity-45"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${scrambling ? 'animate-spin' : ''}`}
            strokeWidth={1.5}
          />
          Suggest strong
        </button>
      </div>

      {/* Password Input + Animated SVG Padlock */}
      <div
        className={`relative flex h-12 items-center gap-2.5 rounded-[10px] border bg-[var(--nr-bg)] px-3 transition-colors duration-150 ${
          shaking
            ? 'nr-pw-shake border-[#e5484d]'
            : focused
              ? 'border-[var(--nr-border-focus)] bg-[var(--nr-card)]'
              : 'border-[var(--nr-border)]'
        }`}
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[var(--nr-raised)] text-[var(--nr-secondary)]">
          <KeyRound className="h-4 w-4" strokeWidth={1.5} />
        </span>

        <input
          id={inputId}
          type={revealed ? 'text' : 'password'}
          name="new-password"
          autoComplete="new-password"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={PASSWORD_MAX_LENGTH}
          disabled={disabled}
          value={scrambling ? displayText : value}
          onChange={(e) => {
            if (scrambling) return
            onChange(e.target.value)
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          aria-describedby={statusId}
          className="min-w-0 flex-1 bg-transparent font-mono text-sm text-[var(--nr-text)] placeholder:font-sans placeholder:text-[var(--nr-muted)] focus:outline-none"
          required
        />

        <button
          type="button"
          onClick={() => setRevealed((v) => !v)}
          aria-label={revealed ? 'Hide password' : 'Show password'}
          aria-pressed={revealed}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--nr-muted)] transition-colors hover:bg-[var(--nr-raised)] hover:text-[var(--nr-text)]"
        >
          {revealed ? (
            <EyeOff className="h-4 w-4" strokeWidth={1.5} />
          ) : (
            <Eye className="h-4 w-4" strokeWidth={1.5} />
          )}
        </button>

        {/* Animated SVG Digital Padlock (moment kept; subtle, glow-free) */}
        <div
          className="relative flex h-8 w-7 shrink-0 items-center justify-center"
          aria-hidden="true"
        >
          {celebrating && (
            <span
              className="nr-pw-halo pointer-events-none absolute inset-[-6px] rounded-full border border-[#4cc38a]/60"
            />
          )}
          <svg
            width="24"
            height="28"
            viewBox="0 0 100 116"
            className={`overflow-visible transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              celebrating ? 'scale-105' : 'scale-100'
            }`}
          >
            <defs>
              <linearGradient id={`${uid}-body`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={palette.hi} />
                <stop offset="1" stopColor={palette.lo} />
              </linearGradient>
            </defs>

            <g
              className="transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ transform: isLocked ? 'translateY(0px)' : 'translateY(-10px)' }}
            >
              <path
                d="M33 60V35.5a17 17 0 0 1 34 0V60"
                fill="none"
                stroke={palette.hi}
                strokeWidth="10"
                strokeLinecap="round"
              />
            </g>

            <rect x="12" y="50" width="76" height="60" rx="18" fill={`url(#${uid}-body)`} />
            <rect
              x="13"
              y="51"
              width="74"
              height="58"
              rx="17"
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="2"
            />

            <path
              d="M50 69.5a6.6 6.6 0 0 1 3.6 12.1l1.3 7.6a2.4 2.4 0 0 1-2.4 2.8h-5a2.4 2.4 0 0 1-2.4-2.8l1.3-7.6A6.6 6.6 0 0 1 50 69.5Z"
              fill="#0f0f10"
              className="transition-opacity duration-200"
              style={{ opacity: isStrong ? 0 : 0.45 }}
            />

            <path
              d="M36.5 80.5L46 89.5L64.5 70.5"
              fill="none"
              stroke="#0f0f10"
              strokeWidth="9"
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={isStrong ? 0 : 1}
              className="transition-[stroke-dashoffset] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            />
          </svg>
        </div>
      </div>

      {/* Calm Graphite Strength Meter & Checklist (zero glows, zero looping shimmer) */}
      <div className="space-y-3 rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[var(--nr-muted)]">Password strength</span>
          <span
            className="font-medium transition-colors duration-150"
            style={{ color: value.length > 0 ? palette.ink : '#85858b' }}
          >
            {value.length === 0 ? '—' : strength.label}
          </span>
        </div>

        {/* Crisp segmented meter (GPU transform scaleX — no layout animation!) */}
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--nr-raised)]">
          <div
            className="h-full w-full origin-left rounded-full transition-[transform,background-color] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transform: `scaleX(${strength.fill})`,
              backgroundColor: value.length > 0 ? palette.main : 'transparent',
            }}
          />
          {[25, 50, 75].map((pct) => (
            <span
              key={pct}
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-[var(--nr-bg)]"
              style={{ left: `${pct}%` }}
            />
          ))}
        </div>

        <div
          id={statusId}
          aria-live="polite"
          className="flex items-center gap-2 text-xs transition-colors duration-150"
          style={{
            color: strength.common
              ? '#f09b9e'
              : strength.level === 4
                ? '#84d9ae'
                : strength.meetsPolicy
                  ? '#93c5fd'
                  : value.length > 0
                    ? '#a1a1a6'
                    : '#85858b',
          }}
        >
          {strength.common ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
          ) : strength.meetsPolicy ? (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
          ) : value.length > 0 ? (
            <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-[var(--nr-warning-text)]" strokeWidth={1.5} />
          ) : null}
          <span>{strength.guidance}</span>
        </div>

        <ul className="grid grid-cols-2 gap-x-3 gap-y-2" aria-label="Password requirements">
          {PASSWORD_RULES.map((rule) => {
            const met = strength.rules[rule.id]
            const warnMiss = shaking && rule.required && !met
            return (
              <li
                key={rule.id}
                className="flex items-center gap-2 text-xs"
                aria-label={`${rule.label}: ${met ? 'met' : 'not met'}`}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 ${
                    met
                      ? 'border-transparent text-[var(--nr-accent-fg)]'
                      : warnMiss
                        ? 'border-[#e5484d] text-transparent'
                        : 'border-[var(--nr-border-mid)] bg-[var(--nr-card)] text-transparent'
                  }`}
                  style={met ? { backgroundColor: palette.main } : undefined}
                >
                  <Check className="h-3 w-3" strokeWidth={2.5} />
                </span>
                <span
                  className={`truncate transition-colors duration-150 ${
                    met
                      ? 'font-medium text-[var(--nr-text)]'
                      : warnMiss
                        ? 'font-medium text-[var(--nr-negative-text)]'
                        : 'text-[var(--nr-muted)]'
                  }`}
                >
                  {rule.label}
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
