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
        <label htmlFor={inputId} className="mb-2 block text-sm font-medium text-[#ededed]">
          {label}
        </label>
      )}
      <div className="relative">
        {leftIcon && (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex w-5 items-center justify-center text-[#85858b]">
            {leftIcon}
          </span>
        )}
        <input
          id={inputId}
          className={`h-11 w-full rounded-[10px] border bg-[#141415] px-3.5 text-sm text-[#ededed] placeholder:text-[#85858b] transition-colors duration-150 focus:bg-[#19191b] focus:outline-none ${
            leftIcon ? 'pl-10' : ''
          } ${
            error
              ? 'border-[#e5484d] focus:border-[#e5484d]'
              : 'border-white/[0.08] focus:border-white/25'
          } ${className}`}
          {...props}
        />
      </div>
      {error && <p className="mt-1.5 text-xs font-medium text-[#e5484d]">{error}</p>}
      {!error && helperText && <p className="mt-1.5 text-xs text-[#85858b]">{helperText}</p>}
    </div>
  )
}
