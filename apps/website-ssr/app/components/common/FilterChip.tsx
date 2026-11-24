import {
  Badge,
  Chip,
  Popover,
  PopoverContent,
  PopoverTrigger
} from '@uni-feedback/ui'
import { ArrowDownUp, Check, X } from 'lucide-react'
import { useState } from 'react'
import { cn } from '~/utils'

export interface FilterOption {
  value: string
  label: string
}

interface FilterChipProps {
  label: string
  options: FilterOption[]
  selectedValue: string | null
  onValueChange: (value: string | null) => void
  placeholder?: string
  variant?: 'filter' | 'sort'
}

export function FilterChip({
  label,
  options,
  selectedValue,
  onValueChange,
  placeholder,
  variant = 'filter'
}: FilterChipProps) {
  const [open, setOpen] = useState(false)

  const selectedOption = selectedValue
    ? options.find((opt) => opt.value === selectedValue)
    : null

  const displayLabel = selectedOption
    ? selectedOption.label
    : placeholder || label
  const chipColor = selectedValue ? undefined : 'gray'
  const isSort = variant === 'sort'

  const handleSelect = (value: string | null) => {
    onValueChange(value)
    setOpen(false)
  }

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    onValueChange(null)
  }

  // Active filters take the brand tint (the same as the selected option in the
  // list below). A sort always has a value, so it is never "on": a quiet
  // neutral chip with its icon. As a solid brand fill it was the loudest thing
  // under the search bar, louder than the filters a student actually set.
  const activeChipClass = isSort
    ? 'bg-tint-gray text-foreground border-tint-gray-border hover:bg-muted'
    : 'bg-primary/10 text-primaryBlue border-primaryBlue/30'
  const showAsActive = isSort || selectedValue

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <div className="flex cursor-pointer">
          {showAsActive ? (
            <Badge
              variant="outline"
              className={cn(
                'text-xs px-2 py-0.5 flex items-center gap-1.5',
                activeChipClass,
                isSort && 'font-medium'
              )}
            >
              {isSort && (
                <ArrowDownUp className="w-3 h-3 text-muted-foreground" />
              )}
              <span>{displayLabel}</span>
              {!isSort && selectedValue && (
                <button
                  onClick={handleClear}
                  className="hover:bg-primaryBlue/10 rounded-sm p-0.5 transition-colors"
                  aria-label="Clear filter"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </Badge>
          ) : (
            <Chip label={displayLabel} color={chipColor} size="sm" />
          )}
        </div>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-2" align="start" sideOffset={8}>
        <div className="max-h-[300px] overflow-y-auto">
          {options.map((option) => (
            <button
              key={option.value}
              onClick={() => handleSelect(option.value)}
              className={cn(
                'w-full text-left px-3 py-2 rounded-md hover:bg-muted text-sm transition-colors flex items-center justify-between',
                option.value === selectedValue
                  ? 'bg-primaryBlue/10 text-primaryBlue font-medium'
                  : 'text-foreground'
              )}
            >
              <span>{option.label}</span>
              {option.value === selectedValue && <Check className="w-4 h-4" />}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
