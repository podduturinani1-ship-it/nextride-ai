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
    'bg-[#ededed] text-[#0f0f10] hover:bg-white border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]',
  secondary:
    'bg-[#232325] text-[#ededed] hover:bg-[#2c2c30] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]',
  ghost:
    'bg-transparent text-[#a1a1a6] hover:bg-[#232325] hover:text-[#ededed] border border-transparent',
  danger:
    'bg-[#e5484d] text-[#0f0f10] hover:bg-[#ee5b60] border border-[#e5484d]',
  success:
    'bg-[#4cc38a] text-[#0f0f10] hover:bg-[#5cd098] border border-[#4cc38a]',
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
      className={`inline-flex items-center justify-center font-medium transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ededed] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100 ${variantClasses[variant]} ${sizeClasses[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />}
      {children}
    </button>
  )
}
