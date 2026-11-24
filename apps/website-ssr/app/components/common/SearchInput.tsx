import { Search } from 'lucide-react'
import type { ReactNode } from 'react'

interface SearchInputProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  onFocus?: () => void
  onBlur?: () => void
  /**
   * Sits inside the field, on the right.
   *
   * Inside rather than under it, because the browse pages read as one chain:
   * search, filter, results. A control on its own row between the search and
   * the filters interrupts that chain; a control within the field reads as an
   * alternative to searching, which is what it is.
   */
  trailing?: ReactNode
}

/**
 * The search field of a browse page: no box, just a line under it, like the
 * listing below it (rows split by lines, headings over lines). The line turns
 * brand on focus. It was a grey rounded box until 2026-11-24, the one filled
 * shape on a page of flat rows. The icon sits on the left edge so the typed
 * text lines up with the chips and tabs under it.
 *
 * The placeholder is `text-sm` but the input stays `text-base`: below 16px,
 * iOS Safari zooms the page in when the field is focused.
 */
export function SearchInput({
  value,
  onChange,
  placeholder = 'Search...',
  onFocus,
  onBlur,
  trailing
}: SearchInputProps) {
  return (
    <div className="flex-1 relative">
      <Search className="pointer-events-none absolute left-0 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="text"
        placeholder={placeholder}
        className={`w-full rounded-none border-b border-border bg-transparent py-2.5 pl-6 text-base text-foreground transition-colors placeholder:text-sm placeholder:text-muted-foreground hover:border-muted-foreground/50 focus:border-primaryBlue focus:outline-none ${trailing ? 'pr-12 sm:pr-48' : 'pr-0'}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
      />
      {trailing && (
        <div className="absolute right-0 top-1/2 -translate-y-1/2">
          {trailing}
        </div>
      )}
    </div>
  )
}
