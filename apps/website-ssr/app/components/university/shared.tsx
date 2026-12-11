import { cn } from '@uni-feedback/ui'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type UIEvent
} from 'react'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import {
  analytics,
  type UniversityLinkTarget,
  type UniversityPageKind
} from '~/utils/analytics'
import { getFacultyPath } from '~/utils/i18n-routes'
import { SchoolLogo } from '../common/SchoolLogo'
import type { SortState } from './tableSort'
import type { UniversityFaculty } from './types'

/**
 * First cell of the degree tables: the faculty's logo, then the degree name
 * and its sub-line. Capped in width so long names wrap instead of pushing the
 * number columns off-screen.
 */
export function DegreeNameCell({
  faculty,
  facultyShortName,
  children
}: {
  faculty: UniversityFaculty | undefined
  facultyShortName: string
  children: ReactNode
}) {
  return (
    <div className="flex max-w-md items-center gap-3">
      <SchoolLogo
        logo={faculty?.logo ?? null}
        name={faculty?.name ?? facultyShortName}
        shortName={facultyShortName}
        size="sm"
      />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  )
}

/** A clickable column header, with `aria-sort` and an arrow for the order */
export function SortableHeader<K extends string>({
  column,
  sort,
  onSort,
  align = 'left',
  className,
  children
}: {
  column: K
  sort: SortState<K>
  onSort: (column: K) => void
  align?: 'left' | 'right'
  className?: string
  children: ReactNode
}) {
  const active = sort.key === column
  const Icon = !active
    ? ArrowUpDown
    : sort.direction === 'asc'
      ? ArrowUp
      : ArrowDown
  return (
    <th
      aria-sort={
        active
          ? sort.direction === 'asc'
            ? 'ascending'
            : 'descending'
          : 'none'
      }
      className={cn(
        'py-1.5 font-medium',
        align === 'right' && 'text-right',
        className
      )}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={cn(
          'inline-flex items-center gap-1 hover:text-foreground',
          active && 'text-foreground'
        )}
      >
        {children}
        <Icon
          aria-hidden="true"
          className={cn('size-3', !active && 'opacity-50')}
        />
      </button>
    </th>
  )
}

/** A link out of a university page, tracked as `university_link_clicked` */
export function TrackedLink({
  to,
  universitySlug,
  page,
  target,
  surface,
  className,
  children
}: {
  to: string
  universitySlug: string | null
  page: UniversityPageKind | 'list'
  target: UniversityLinkTarget
  surface: string
  className?: string
  children: ReactNode
}) {
  return (
    <Link
      to={to}
      className={className ?? 'text-primaryBlue hover:underline'}
      onClick={() =>
        analytics.university.linkClicked({
          universitySlug,
          page,
          target,
          surface
        })
      }
    >
      {children}
    </Link>
  )
}

/**
 * Links to each faculty: its logo, short name and full name (up to two
 * lines). One column on phones, two from `sm`, three from `lg`. Chosen on
 * 2026-12-11 over wide cards that also listed degrees per type and feedback
 * (a dozen of them at ULisboa pushed the campus map screens down) and over
 * big centred logos: the short name is what students look for, and the logo
 * keeps its frame so every logo shows at the same size. No feedback count:
 * students browsing faculties look for theirs, not for a ranking.
 *
 * Most feedback first (not shown, but it puts the faculties most of our
 * students come from on the first screen; alphabetical put IST last, tried
 * 2026-12-11), then by short name. In a box of fixed height that scrolls
 * (about three and a half rows, so a cut-off card says there is more, with
 * a fade at the bottom until the end), so the campus map below stays close. Every faculty is in the page: no "Ver
 * todas" button (tried 2026-12-11), and no search, since a university has
 * at most about 20 and the logos are easy to spot.
 */
export function FacultyCards({
  faculties,
  universitySlug,
  page
}: {
  faculties: UniversityFaculty[]
  universitySlug: string
  page: UniversityPageKind
}) {
  const lang = useLang()
  // Most feedback first, a proxy for where our students are; then by short
  // name, so the many with little or none keep a stable order
  const sorted = [...faculties].sort(
    (a, b) =>
      b.feedbackCount - a.feedbackCount ||
      a.shortName.localeCompare(b.shortName, 'pt', { sensitivity: 'base' })
  )
  const boxRef = useRef<HTMLDivElement>(null)
  const scrolled = useRef(false)
  // More cards below the box's bottom edge: shows the fade
  const [moreBelow, setMoreBelow] = useState(false)

  const measure = (box: HTMLElement) =>
    setMoreBelow(box.scrollTop + box.clientHeight < box.scrollHeight - 4)

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    measure(box)
    const observer = new ResizeObserver(() => measure(box))
    observer.observe(box)
    return () => observer.disconnect()
  }, [faculties])

  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    measure(event.currentTarget)
    if (scrolled.current) return
    scrolled.current = true
    analytics.university.facultiesScrolled({
      universitySlug,
      page,
      facultyCount: faculties.length
    })
  }

  return (
    <div className="relative">
      <div
        ref={boxRef}
        onScroll={onScroll}
        // The padding keeps hover borders and focus rings from being clipped
        className="-m-1 grid max-h-[26rem] gap-2.5 overflow-y-auto p-1 sm:max-h-[20.5rem] sm:grid-cols-2 lg:grid-cols-3"
      >
        {sorted.map((faculty) => (
          <TrackedLink
            key={faculty.id}
            to={getFacultyPath(lang, faculty.slug)}
            universitySlug={universitySlug}
            page={page}
            target="faculty"
            surface="faculty_cards"
            className="flex min-w-0 items-center gap-3 rounded-lg border border-border p-3 text-foreground transition-colors hover:border-primaryBlue"
          >
            <SchoolLogo
              logo={faculty.logo}
              name={faculty.name}
              shortName={faculty.shortName}
              decorative
            />
            <span className="min-w-0 flex-1">
              <span className="block font-bold leading-tight">
                {faculty.shortName}
              </span>
              <span className="mt-0.5 line-clamp-2 text-sm leading-snug text-muted-foreground">
                {faculty.name}
              </span>
            </span>
          </TrackedLink>
        ))}
      </div>
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-x-0 -bottom-1 h-12 bg-gradient-to-t from-background to-transparent transition-opacity',
          moreBelow ? 'opacity-100' : 'opacity-0'
        )}
      />
    </div>
  )
}
