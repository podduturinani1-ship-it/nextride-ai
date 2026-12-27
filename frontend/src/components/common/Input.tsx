import React from 'react'

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  helperText?: string
  leftIcon?: React.ReactNode
}

export function Input({
  label,
  error,
  helperText,
  leftIcon,
  className = '',
  id,
  ...props
}: InputProps) {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined)
  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className="mb-2 block text-sm font-medium text-[var(--nr-text)]">
          {label}
        </label>
      )}
      <div className="relative">
        {leftIcon && (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex w-5 items-center justify-center text-[var(--nr-muted)]">
            {leftIcon}
          </span>
        )}
        <input
          id={inputId}
          className={`h-11 w-full rounded-[10px] border bg-[var(--nr-bg)] px-3.5 text-sm text-[var(--nr-text)] placeholder:text-[var(--nr-muted)] transition-colors duration-150 focus:bg-[var(--nr-card)] focus:outline-none ${
            leftIcon ? 'pl-10' : ''
          } ${
            error
              ? 'border-[var(--nr-negative)] focus:border-[var(--nr-negative)]'
              : 'border-[var(--nr-border-mid)] focus:border-[var(--nr-border-focus)]'
          } ${className}`}
          {...props}
        />
      </div>
      {error && <p className="mt-1.5 text-xs font-medium text-[var(--nr-negative-text)]">{error}</p>}
      {!error && helperText && <p className="mt-1.5 text-xs text-[var(--nr-muted)]">{helperText}</p>}
    </div>
  )
}
