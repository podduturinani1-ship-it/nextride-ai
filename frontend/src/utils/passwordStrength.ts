/**
 * NextRide AI password strength assessment & CSPRNG password generator.
 * Pure client-side guidance — server-side validation in Flask remains authoritative.
 * Never logs, persists, or transmits password values outside form submission.
 */

export type PasswordRuleId = 'length' | 'case' | 'number' | 'symbol'

export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 64

export const PASSWORD_RULES: Array<{
  id: PasswordRuleId
  label: string
  required: boolean
}> = [
  { id: 'length', label: `${PASSWORD_MIN_LENGTH}+ characters`, required: true },
  { id: 'case', label: 'Upper & lower', required: true },
  { id: 'number', label: 'A number (0–9)', required: true },
  { id: 'symbol', label: 'A symbol (#$&)', required: false },
]

export const PASSWORD_LEVELS = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'] as const

export interface PasswordStrengthResult {
  /** Progress bar fill from 0 to 1 */
  fill: number
  /** 0 Too weak · 1 Weak · 2 Fair · 3 Good · 4 Strong */
  level: 0 | 1 | 2 | 3 | 4
  label: (typeof PASSWORD_LEVELS)[number]
  rules: Record<PasswordRuleId, boolean>
  common: boolean
  meetsPolicy: boolean
  guidance: string
  missing: PasswordRuleId[]
}

const COMMON_WEAK = new Set([
  'password',
  'passw0rd',
  'qwerty',
  'qwertyuiop',
  'letmein',
  'iloveyou',
  'welcome',
  'admin',
  'monkey',
  'dragon',
  'football',
  'baseball',
  'sunshine',
  'princess',
  'abc123',
  'abcdef',
  'abcdef12',
  'login',
  'master',
  'hello',
  'freedom',
  'whatever',
  'trustno1',
  'superman',
  'starwars',
  'secret',
  '12345678',
  '123456789',
  '1234567890',
  '987654321',
])

export function assessPasswordStrength(password: string): PasswordStrengthResult {
  const rules: Record<PasswordRuleId, boolean> = {
    length: password.length >= PASSWORD_MIN_LENGTH,
    case: /[a-z]/.test(password) && /[A-Z]/.test(password),
    number: /\d/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password),
  }

  const lower = password.toLowerCase()
  const common =
    password.length > 0 &&
    (COMMON_WEAK.has(lower) ||
      /^(.)\1+$/.test(password) ||
      /^0?123456789?0?$/.test(password))

  const missing = PASSWORD_RULES.filter((r) => !rules[r.id]).map((r) => r.id)
  const requiredMet = rules.length && rules.case && rules.number && !common
  const allMet = requiredMet && rules.symbol

  let fill = 0
  if (password.length > 0) {
    const classCount = [
      /[a-z]/.test(password),
      /[A-Z]/.test(password),
      /\d/.test(password),
      /[^A-Za-z0-9]/.test(password),
    ].filter(Boolean).length

    fill =
      (Math.min(password.length, 14) / 14) * 0.5 +
      Math.max(0, classCount - 1) * 0.13 +
      (rules.length ? 0.11 : 0)

    if (requiredMet && !allMet) fill = Math.max(0.76, Math.min(0.84, fill))
    if (allMet) fill = password.length >= 12 ? 1 : 0.92
    if (common) fill = Math.min(fill, 0.14)
    fill = Math.max(0.08, Math.min(1, fill))
  }

  let level: 0 | 1 | 2 | 3 | 4 = 0
  if (!password.length || common) {
    level = 0
  } else if (allMet) {
    level = 4
  } else if (requiredMet) {
    level = 3
  } else if (fill >= 0.45) {
    level = 2
  } else if (fill >= 0.25) {
    level = 1
  } else {
    level = 0
  }

  let guidance = `Use at least ${PASSWORD_MIN_LENGTH} characters with mixed case and a number`
  if (common) {
    guidance = 'Too common or predictable. Try a unique phrase or Suggest strong'
  } else if (password.length > 0 && !rules.length) {
    guidance = `Add ${PASSWORD_MIN_LENGTH - password.length} more character${
      PASSWORD_MIN_LENGTH - password.length === 1 ? '' : 's'
    }`
  } else if (password.length > 0 && !rules.case) {
    guidance = 'Include both uppercase and lowercase letters'
  } else if (password.length > 0 && !rules.number) {
    guidance = 'Add at least one number (0–9)'
  } else if (requiredMet && !rules.symbol) {
    guidance = 'Meets NextRide policy. Add a symbol for extra strength'
  } else if (allMet) {
    guidance = 'Strong password — ready to create your account'
  }

  return {
    fill,
    level,
    label: PASSWORD_LEVELS[level],
    rules,
    common,
    meetsPolicy: requiredMet,
    guidance,
    missing,
  }
}

const LOWER = 'abcdefghijkmnopqrstuvwxyz'
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITS = '23456789'
const SYMBOLS = '!@#$%&*?'

/** Cryptographically secure uniform index via Web Crypto API. */
function secureIndex(max: number): number {
  const buf = new Uint32Array(1)
  const limit = Math.floor(0x100000000 / max) * max
  let value = 0
  do {
    crypto.getRandomValues(buf)
    value = buf[0]
  } while (value >= limit)
  return value % max
}

/**
 * Generates a strong password using crypto.getRandomValues in a readable "xxxxx-xxxxx-xxxxx" pattern.
 * Guarantees lowercase, uppercase, digit, and symbol (hyphen + optional special symbol).
 */
export function generateStrongPassword(): string {
  const pick = (alphabet: string) => alphabet[secureIndex(alphabet.length)]
  const groups = Array.from({ length: 3 }, () =>
    Array.from({ length: 5 }, () => pick(LOWER))
  )
  const slots = Array.from({ length: 15 }, (_, idx) => idx)
  const takeSlot = () => slots.splice(secureIndex(slots.length), 1)[0]

  const upperSlot = takeSlot()
  const digitSlot = takeSlot()
  const symbolSlot = takeSlot()

  groups.forEach((group, gi) => {
    group.forEach((_, i) => {
      const flat = gi * 5 + i
      if (flat === upperSlot) group[i] = pick(UPPER)
      else if (flat === digitSlot) group[i] = pick(DIGITS)
      else if (flat === symbolSlot) group[i] = pick(SYMBOLS)
    })
  })

  return groups.map((g) => g.join('')).join('-')
}

export const SCRAMBLE_CHARS = LOWER + UPPER + DIGITS + SYMBOLS
