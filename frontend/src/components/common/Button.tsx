import React from 'react'
import { Loader2 } from 'lucide-react'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'
type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  fullWidth?: boolean
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--nr-accent)] text-[var(--nr-accent-fg)] hover:bg-[var(--nr-accent-hover)] border border-[var(--nr-border)] shadow-[inset_0_1px_0_var(--nr-accent-inset)]',
  secondary:
    'bg-[var(--nr-raised)] text-[var(--nr-text)] hover:bg-[var(--nr-hover)] border border-[var(--nr-border)] shadow-[inset_0_1px_0_var(--nr-raised-inset)]',
  ghost:
    'bg-transparent text-[var(--nr-secondary)] hover:bg-[var(--nr-raised)] hover:text-[var(--nr-text)] border border-transparent',
  danger:
    'bg-[var(--nr-negative)] text-[var(--nr-negative-fg)] hover:bg-[var(--nr-negative-hover)] border border-[var(--nr-negative)]',
  success:
    'bg-[var(--nr-positive)] text-[var(--nr-positive-fg)] hover:bg-[var(--nr-positive-hover)] border border-[var(--nr-positive)]',
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-sm rounded-[8px] gap-2',
  md: 'h-11 px-4 text-sm rounded-[10px] gap-2',
  lg: 'h-12 px-5 text-[15px] rounded-[10px] gap-2',
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  className = '',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-medium transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nr-accent)] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100 ${variantClasses[variant]} ${sizeClasses[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />}
      {children}
    </button>
  )
}
