import { cn } from '@uni-feedback/ui'
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, Star } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang, useWorkloadLabel } from '~/hooks'
import {
  analytics,
  getPageName,
  type FacultyLinkTarget,
  type FacultyPageKind
} from '~/utils/analytics'
import { getCoursePath, getDegreePath } from '~/utils/i18n-routes'
import { userPreferences } from '~/utils/userPreferences'
import { CampusMap, campusAddress } from '../common/campusMap'
import { formatGrade, formatInt, formatNumber } from '../degree/content'
import { SectionShell } from '../degree/DegreeSections'
import { JointDegreeBadge, type JointSchool } from '../degree/JointDegreeBadge'
import type { SortState } from '../university/tableSort'
import {
  FACULTY_HIGHLIGHT_MIN_FEEDBACK,
  type FacultyCampus,
  type FacultyCourseStat,
  type FacultyHighlights
} from './types'

/** Who the page is about, for analytics */
export interface FacultyTrack {
  facultySlug: string
  page: FacultyPageKind
}

export function trackFacultyLink(
  track: FacultyTrack,
  target: FacultyLinkTarget,
  surface: string
) {
  analytics.faculty.linkClicked({
    facultySlug: track.facultySlug,
    page: track.page,
    target,
    surface
  })
}

/**
 * A degree's name (linked) over its acronym, the first cell of every table.
 */
export function DegreeCell({
  facultySlug,
  degree,
  track,
  surface,
  note,
  badgeSurface
}: {
  facultySlug: string
  degree: {
    acronym: string
    name: string
    slug: string | null
    /** A joint degree's other schools: a `JointDegreeBadge` by the acronym */
    jointSchools?: JointSchool[]
  }
  track: FacultyTrack
  surface: string
  note?: ReactNode
  /** Shows the joint-degree badge (hub and type pages), named for analytics */
  badgeSurface?: 'faculty_hub' | 'faculty_type_page'
}) {
  const lang = useLang()
  return (
    <div className="min-w-0">
      {degree.slug ? (
        <Link
          to={getDegreePath(lang, facultySlug, degree.slug)}
          onClick={() => {
            trackFacultyLink(track, 'degree', surface)
            userPreferences.set({
              lastSelectedFacultySlug: facultySlug,
              lastSelectedDegreeSlug: degree.slug ?? undefined
            })
          }}
          className="font-semibold text-primaryBlue hover:underline"
        >
          {degree.name}
        </Link>
      ) : (
        <span className="font-semibold">{degree.name}</span>
      )}
      <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        {degree.acronym}
        {badgeSurface && (
          <JointDegreeBadge
            schools={degree.jointSchools ?? []}
            degreeSlug={degree.slug}
            pageSlug={facultySlug}
            surface={badgeSurface}
          />
        )}
      </span>
      {note && (
        <span className="block text-xs text-muted-foreground">{note}</span>
      )}
    </div>
  )
}

/** A plain comparison table; cells are rendered by the caller */
export function CompareTable<K extends string = string>({
  head,
  rows,
  minWidth = 'min-w-[36rem]',
  maxHeight,
  sort
}: {
  head: ReactNode[]
  rows: { key: string | number; cells: ReactNode[] }[]
  minWidth?: string
  /**
   * Makes headers clickable: `columns[i]` is the sort key of `head[i]`, or
   * null for a column that doesn't sort. The caller orders the rows (pair
   * with `useTableSort` and `sortRows` from `university/tableSort`).
   */
  sort?: {
    columns: (K | null)[]
    state: SortState<K>
    onSort: (key: K) => void
  }
  /**
   * Caps the table's height (a Tailwind class, `max-h-[30rem]`): only the
   * rows scroll, in their own box under the header, so the header never
   * moves (no overscroll bounce, no scrollbar beside it).
   */
  maxHeight?: string
}) {
  const headerCell = (h: ReactNode, i: number) => {
    const key = sort?.columns[i] ?? null
    const active = key !== null && sort?.state.key === key
    const direction = active ? sort?.state.direction : undefined
    const Icon =
      direction === 'asc'
        ? ArrowUp
        : direction === 'desc'
          ? ArrowDown
          : ArrowUpDown
    return {
      ariaSort:
        key === null
          ? undefined
          : direction === 'asc'
            ? ('ascending' as const)
            : direction === 'desc'
              ? ('descending' as const)
              : ('none' as const),
      content:
        key === null || !sort ? (
          h
        ) : (
          <button
            type="button"
            onClick={() => sort.onSort(key)}
            className={cn(
              'inline-flex items-center gap-1 text-left hover:text-foreground',
              active && 'text-foreground'
            )}
          >
            {h}
            <Icon
              aria-hidden="true"
              className={cn('size-3 shrink-0', !active && 'opacity-50')}
            />
          </button>
        )
    }
  }
  const headClass =
    'border-b border-border px-2 py-1.5 text-left text-xs font-medium text-muted-foreground'
  const cellClass =
    'border-b border-border px-2 py-2.5 align-top tabular-nums text-foreground'

  if (maxHeight) {
    // A <table> can't scroll its body apart from its head, so this one is a
    // grid with table roles. The head and the body are subgrids of one grid:
    // they share its columns, but only the body scrolls. The first column
    // takes the spare width, like the plain table gives it to the long names.
    const row = 'col-span-full grid grid-cols-subgrid'
    // A classic (non-overlay) vertical scrollbar takes its width out of the
    // body, but the body's cells still span the shared columns, so they'd
    // overflow it by that width and add a horizontal scrollbar. The body clips
    // sideways instead, and the last column gets enough right padding (more
    // than any classic scrollbar is wide) that only padding goes under it.
    const lastCol = (i: number) => i === head.length - 1 && 'pr-5'
    return (
      <div className="overflow-x-auto">
        <div
          role="table"
          className={cn('grid text-sm', minWidth)}
          style={{
            gridTemplateColumns: `minmax(min-content, 1fr) repeat(${head.length - 1}, auto)`
          }}
        >
          <div role="rowgroup" className={row}>
            <div role="row" className={row}>
              {head.map((h, i) => {
                const { ariaSort, content } = headerCell(h, i)
                return (
                  <div
                    key={i}
                    role="columnheader"
                    aria-sort={ariaSort}
                    className={cn(headClass, lastCol(i))}
                  >
                    {content}
                  </div>
                )
              })}
            </div>
          </div>
          <div
            role="rowgroup"
            className={cn(row, 'overflow-x-hidden overflow-y-auto', maxHeight)}
          >
            {rows.map((r) => (
              <div key={r.key} role="row" className={row}>
                {r.cells.map((cell, i) => (
                  <div
                    key={i}
                    role="cell"
                    className={cn(cellClass, lastCol(i))}
                  >
                    {cell}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className={cn('w-full border-collapse text-sm', minWidth)}>
        <thead>
          <tr>
            {head.map((h, i) => {
              const { ariaSort, content } = headerCell(h, i)
              return (
                <th key={i} aria-sort={ariaSort} className={headClass}>
                  {content}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, i) => (
                <td key={i} className={cellClass}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function NoData() {
  const { t } = useTranslation('browse')
  return (
    <span className="text-muted-foreground">{t('faculty_hub.no_data')}</span>
  )
}

export function SourceNote({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-xs text-muted-foreground">{children}</p>
}

/* ------------------------------------------------------------------ */
/* As cadeiras segundo os alunos                                       */
/* ------------------------------------------------------------------ */

function CourseList({
  title,
  courses,
  value,
  track,
  surface
}: {
  title: string
  courses: FacultyCourseStat[]
  value: (course: FacultyCourseStat) => ReactNode
  track: FacultyTrack
  surface: string
}) {
  const lang = useLang()
  if (courses.length === 0) return null
  return (
    <div>
      <h3 className="mb-1 text-base font-semibold text-foreground">{title}</h3>
      <ul>
        {courses.map((course, i) => (
          <li key={course.id}>
            <Link
              to={getCoursePath(lang, course.id)}
              onClick={() => {
                trackFacultyLink(track, 'course', surface)
                analytics.discovery.courseCardClicked({
                  courseId: course.id,
                  sourcePage: getPageName(window.location.pathname),
                  positionInList: i
                })
              }}
              className="flex items-baseline justify-between gap-3 border-b border-border py-2 text-foreground hover:text-primaryBlue"
            >
              <span className="min-w-0">{course.name}</span>
              <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                {value(course)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function FacultyHighlightsSection({
  highlights,
  track,
  footer
}: {
  highlights: FacultyHighlights
  track: FacultyTrack
  footer?: ReactNode
}) {
  const { t } = useTranslation('browse')
  const lang = useLang()
  const workloadLabel = useWorkloadLabel()
  return (
    <SectionShell id="cadeiras" title={t('faculty_hub.sections.highlights')}>
      <div className="grid gap-6 md:grid-cols-3">
        <CourseList
          title={t('faculty_hub.highlights.most_feedback')}
          courses={highlights.mostFeedback}
          value={(c) =>
            t('degree_page.facts.feedback', {
              count: c.feedbackCount,
              n: formatInt(c.feedbackCount, lang)
            })
          }
          track={track}
          surface="highlights_most_feedback"
        />
        <CourseList
          title={t('faculty_hub.highlights.best')}
          courses={highlights.best}
          value={(c) => (
            <span className="inline-flex items-center gap-1">
              <Star
                aria-hidden="true"
                className="size-3.5 fill-rating text-rating"
              />
              {formatGrade(c.rating, lang)}
            </span>
          )}
          track={track}
          surface="highlights_best"
        />
        <CourseList
          title={t('faculty_hub.highlights.heaviest')}
          courses={highlights.heaviest}
          value={(c) => workloadLabel(c.workload)}
          track={track}
          surface="highlights_heaviest"
        />
      </div>
      <SourceNote>
        {t('faculty_hub.highlights.hint', {
          count: FACULTY_HIGHLIGHT_MIN_FEEDBACK,
          n: formatNumber(FACULTY_HIGHLIGHT_MIN_FEEDBACK, lang)
        })}
      </SourceNote>
      {footer}
    </SectionShell>
  )
}

/** Equal up to a trailing slash */
function sameUrl(a: string, b?: string | null) {
  return !!b && a.replace(/\/+$/, '') === b.replace(/\/+$/, '')
}

export function hasHighlights(h: FacultyHighlights) {
  return h.mostFeedback.length + h.best.length + h.heaviest.length > 0
}

/* ------------------------------------------------------------------ */
/* Campi                                                               */
/* ------------------------------------------------------------------ */

export function CampusesSection({
  campuses,
  facultyWebsite,
  track
}: {
  campuses: FacultyCampus[]
  /** Already linked in the header, so a campus link to it is left out */
  facultyWebsite?: string | null
  track: FacultyTrack
}) {
  const { t } = useTranslation('browse')
  const lang = useLang()
  return (
    <SectionShell
      id="campi"
      title={t(
        campuses.length > 1
          ? 'faculty_hub.sections.campuses'
          : 'faculty_hub.sections.campus'
      )}
    >
      <CampusMap
        items={campuses.map((campus) => ({
          key: String(campus.id),
          title: campus.name,
          pinLabel: campus.name,
          address: campusAddress(campus),
          latitude: campus.latitude,
          longitude: campus.longitude,
          details: [
            [campus.phone, campus.email].filter(Boolean).join(' · '),
            campus.degreeCount > 0
              ? t('faculty_hub.campus.degrees', {
                  count: campus.degreeCount,
                  n: formatNumber(campus.degreeCount, lang)
                })
              : ''
          ]
            .filter(Boolean)
            .join(' · '),
          website:
            campus.url && !sameUrl(campus.url, facultyWebsite)
              ? campus.url
              : null
        }))}
        onSelect={(item, surface) =>
          analytics.discovery.campusSelected({
            page: 'faculty',
            facultySlug: track.facultySlug,
            campus: item.title,
            surface
          })
        }
        onCopyAddress={(item) =>
          analytics.discovery.campusAddressCopied({
            page: 'faculty',
            facultySlug: track.facultySlug,
            campus: item.title
          })
        }
        onDirections={(item) => {
          trackFacultyLink(track, 'campus_map', 'campuses')
          analytics.discovery.campusDirectionsClicked({
            page: 'faculty',
            facultySlug: track.facultySlug,
            campus: item.title
          })
        }}
        onWebsite={() => trackFacultyLink(track, 'campus_website', 'campuses')}
      />
    </SectionShell>
  )
}

/* ------------------------------------------------------------------ */
/* Relacionados                                                        */
/* ------------------------------------------------------------------ */

export interface RelatedLink {
  key: string
  kicker: string
  label: string
  href: string
  target: FacultyLinkTarget
}

export function FacultyRelatedSection({
  links,
  track
}: {
  links: RelatedLink[]
  track: FacultyTrack
}) {
  const { t } = useTranslation('browse')
  return (
    <SectionShell id="relacionados" title={t('faculty_hub.sections.related')}>
      <ul className="grid gap-2.5 sm:grid-cols-2">
        {links.map((link) => (
          <li key={link.key}>
            <Link
              to={link.href}
              onClick={() => trackFacultyLink(track, link.target, 'related')}
              className="block h-full rounded-lg border border-border px-4 py-3 text-foreground transition-colors hover:border-primaryBlue"
            >
              <small className="block text-xs text-muted-foreground">
                {link.kicker}
              </small>
              <b className="block">{link.label}</b>
            </Link>
          </li>
        ))}
      </ul>
    </SectionShell>
  )
}

/** "Comparar as licenciaturas →" */
export function ArrowLink({
  to,
  onClick,
  children
}: {
  to: string
  onClick?: () => void
  children: ReactNode
}) {
  return (
    <Link
      to={to}
      onClick={onClick}
      className="mt-4 inline-flex items-center gap-1.5 font-semibold text-primaryBlue hover:underline"
    >
      {children}
      <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  )
}
