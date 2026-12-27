import { Moon, Sun } from 'lucide-react'
import { useTheme } from '../../context/ThemeContext'

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useTheme()
  const isDark = theme === 'dark'
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode'

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={label}
      aria-label={label}
      data-testid="theme-toggle"
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-card)] text-[var(--nr-secondary)] transition-colors duration-150 hover:bg-[var(--nr-raised)] hover:text-[var(--nr-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nr-accent)] ${className}`}
    >
      {isDark ? (
        <Sun className="h-[17px] w-[17px]" strokeWidth={1.6} aria-hidden="true" />
      ) : (
        <Moon className="h-[17px] w-[17px]" strokeWidth={1.6} aria-hidden="true" />
      )}
    </button>
  )
}
