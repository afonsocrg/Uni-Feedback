import { Badge } from '@uni-feedback/ui'
import { cn } from '~/utils'

interface ToggleChipProps {
  label: string
  isActive: boolean
  onClick: () => void
  /** Shown but not pickable (a plan version that doesn't exist with the other picks) */
  disabled?: boolean
}

/**
 * A single-value filter chip that toggles itself on and off.
 *
 * The counterpart to <FilterChip>, which is one chip hiding a list behind a
 * popover. Use this when the options are few and worth showing at a glance (the
 * five universities on the faculty picker); use <FilterChip> when they aren't.
 *
 * Active styling matches <FilterChip>'s so a row can mix the two without
 * looking like two different controls.
 */
export function ToggleChip({
  label,
  isActive,
  onClick,
  disabled = false
}: ToggleChipProps) {
  return (
    <Badge
      asChild
      variant="outline"
      className={cn(
        'cursor-pointer text-xs px-2 py-0.5 transition-colors',
        isActive
          ? 'bg-primary/10 text-primaryBlue border-primaryBlue/30'
          : 'bg-tint-gray text-tint-gray-fg border-tint-gray-border hover:bg-muted',
        disabled && 'cursor-not-allowed opacity-40 hover:bg-tint-gray'
      )}
    >
      <button
        type="button"
        onClick={onClick}
        aria-pressed={isActive}
        disabled={disabled}
      >
        {label}
      </button>
    </Badge>
  )
}
