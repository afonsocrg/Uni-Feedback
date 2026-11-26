import { ChevronRight } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useLang, useTermLabel } from '~/hooks'
import type {
  DegreePlanData,
  PlanEntry,
  PlanVersion
} from '~/lib/degreePlan.server'
import { cn, insensitiveMatch } from '~/utils'
import { RowTag } from '../common/RowTag'
import { CourseRow } from '../course/CourseTable'
import {
  compareCourses,
  yearAnchorId,
  type AcademicTermInfo,
  type SortOption
} from '../course/courseSections'
import type { CourseWithFeedback } from '../course/types'
import type { PlanFilter } from './PlanCourseList'
import { usePlanText } from './planLayout'
import { describeVersions, versionAxes, type VersionAxis } from './planVersions'

/**
 * The course browser's listing when the version picker matches more than one
 * version (FCUL Biologia on "Todos": 29 ramo and minor combinations, MEI's 7
 * specializations): every course those versions allow, as one flat list by
 * year, like the listing of a degree without a plan. No pools and no
 * mandatory or option mark (the owner found it distracting while browsing):
 * a row says its semester, "só Ramo X" when not every matching version has
 * it, and "também 3.º ano" when another version puts it in another year.
 *
 * A course is listed once per year it sits in. Entries with no course page
 * (a dissertation, an option at another school) are muted rows, but a
 * placeholder ("Optativa Livre") is left out: it names no course. Like the
 * plan view, a pool with no option that has a page here is left out whole.
 */

/** A name that stands for "any course", not a course */
const PLACEHOLDER =
  /^(fuc\s+)?(optativas?|opcional|opcionais|op[çc](ão|ões|ao|oes)(\(ões\))?|electives?|free electives?)(\s+livres?(\(s\))?)?$/i

interface MergedEntry {
  key: string
  course: CourseWithFeedback | null
  name: string
  /** Versions where it's a fixed course, and where it's a pool's option */
  fixedIn: Set<number>
  optionIn: Set<number>
  /** Per year it sits in, the terms it's placed in there */
  years: Map<number, Set<number>>
  /** "Ramo X", "Minor em Y": the versions that have it, when not all do */
  where: string[]
}

interface MergedRow {
  entry: MergedEntry
  terms: AcademicTermInfo[]
  otherYears: number[]
  position: number
}

export interface MergedListing {
  years: { year: number; rows: MergedRow[] }[]
  /** Courses listed (one listed in two years counts once) */
  count: number
  filtering: boolean
}

const entryKey = (entry: PlanEntry) =>
  entry.course ? `c${entry.course.id}` : `n${entry.name ?? ''}`

export function usePlanMergedListing({
  plan,
  matching,
  academicTerms,
  coursesById,
  filter,
  sortBy
}: {
  plan: DegreePlanData | null
  /** The versions the pick allows; the listing is empty unless several */
  matching: PlanVersion[]
  academicTerms: AcademicTermInfo[]
  coursesById: Map<number, CourseWithFeedback>
  filter: PlanFilter
  sortBy: SortOption
}): MergedListing {
  const { t } = useTranslation('browse')

  return useMemo(() => {
    const filtering =
      filter.query.trim().length > 0 ||
      filter.trackCourseIds !== null ||
      filter.hasMandatoryExam !== null ||
      filter.fixed !== null
    if (!plan || matching.length < 2) return { years: [], count: 0, filtering }

    const axes = versionAxes(plan.versions)
    const matchingIds = new Set(matching.map((v) => v.id))
    const allIds = matching.map((v) => v.id)
    const termsById = new Map(academicTerms.map((term) => [term.id, term]))

    const entries = new Map<string, MergedEntry>()
    const add = (
      entry: PlanEntry,
      fixed: boolean,
      versionId: number | null,
      yearFrom: number,
      yearTo: number,
      termId: number | null
    ) => {
      if (!entry.course && (!entry.name || PLACEHOLDER.test(entry.name.trim())))
        return
      const key = entryKey(entry)
      let merged = entries.get(key)
      if (!merged) {
        merged = {
          key,
          course: entry.course
            ? (coursesById.get(entry.course.id) ?? null)
            : null,
          name: entry.course?.name ?? entry.name ?? '',
          fixedIn: new Set(),
          optionIn: new Set(),
          years: new Map(),
          where: []
        }
        entries.set(key, merged)
      }
      for (const id of versionId === null ? allIds : [versionId])
        (fixed ? merged.fixedIn : merged.optionIn).add(id)
      for (let year = yearFrom; year <= yearTo; year++) {
        const terms = merged.years.get(year) ?? new Set<number>()
        if (termId !== null) terms.add(termId)
        merged.years.set(year, terms)
      }
    }

    for (const item of plan.items) {
      if (item.versionId !== null && !matchingIds.has(item.versionId)) continue
      if (item.kind === 'course') {
        add(
          {
            course: item.course,
            name: item.label,
            ects: item.ects,
            group: null
          },
          true,
          item.versionId,
          item.yearFrom,
          item.yearTo,
          item.termId
        )
        continue
      }
      // As in the plan view: a choice with no course to open has nothing to
      // rate or compare here
      if (!item.options.some((option) => option.course !== null)) continue
      for (const option of item.options)
        add(
          option,
          false,
          item.versionId,
          item.yearFrom,
          item.yearTo,
          item.termId
        )
    }

    const whereLabel = (axis: VersionAxis, value: string | null) => {
      if (axis.name === null) return value ?? ''
      if (value === null)
        return (
          axis.noneLabel ??
          t('degree_courses.merged.where_none', { axis: axis.name })
        )
      return axis.name.toLowerCase() === 'minor'
        ? t('degree_courses.merged.where_minor', { value })
        : t('degree_courses.merged.where_facet', { axis: axis.name, value })
    }

    const query = filter.query.trim()
    const passes = (entry: MergedEntry) => {
      if (filter.fixed === true && entry.fixedIn.size === 0) return false
      if (filter.fixed === false && entry.optionIn.size === 0) return false
      if (
        filter.trackCourseIds !== null &&
        !(entry.course && filter.trackCourseIds.has(entry.course.id))
      )
        return false
      if (
        filter.hasMandatoryExam !== null &&
        entry.course?.hasMandatoryExam !== filter.hasMandatoryExam
      )
        return false
      if (!query) return true
      const text = entry.course
        ? `${entry.course.name} ${entry.course.acronym} ${entry.course.altName ?? ''}`
        : entry.name
      return insensitiveMatch(text, query)
    }

    const listed = [...entries.values()].filter(passes)
    for (const entry of listed)
      entry.where = describeVersions(
        axes,
        matching,
        new Set([...entry.fixedIn, ...entry.optionIn]),
        whereLabel
      )

    // A name without a page has nothing to rank by: after those that do
    const byCourse = compareCourses(sortBy)
    listed.sort((a, b) => {
      if (!a.course || !b.course) {
        if (a.course) return -1
        if (b.course) return 1
        return a.name.localeCompare(b.name)
      }
      return byCourse(a.course, b.course)
    })

    const byYear = new Map<number, MergedRow[]>()
    for (const entry of listed)
      for (const [year, termIds] of entry.years) {
        const rows = byYear.get(year) ?? []
        rows.push({
          entry,
          terms: [...termIds]
            .flatMap((id) => {
              const term = termsById.get(id)
              return term ? [term] : []
            })
            .sort((a, b) => a.startTick - b.startTick),
          otherYears: [...entry.years.keys()]
            .filter((other) => other !== year)
            .sort((a, b) => a - b),
          position: 0
        })
        byYear.set(year, rows)
      }

    let position = 0
    const years = [...byYear.keys()]
      .sort((a, b) => a - b)
      .map((year) => {
        const rows = byYear.get(year) ?? []
        for (const row of rows) row.position = position++
        return { year, rows }
      })

    return { years, count: listed.length, filtering }
  }, [plan, matching, academicTerms, coursesById, filter, sortBy, t])
}

/** How many "só …" values a row shows before "+N" */
const WHERE_SHOWN = 2

export function PlanMergedList({
  listing,
  collapsedYears,
  onYearToggle
}: {
  listing: MergedListing
  /** Years the student folded; a search or filter shows every year */
  collapsedYears: Set<number>
  onYearToggle: (year: number) => void
}) {
  const { t } = useTranslation('browse')
  const lang = useLang()
  const termLabel = useTermLabel()
  const { yearLabel } = usePlanText()

  const tagsOf = (row: MergedRow) => {
    const { where } = row.entry
    const shown = where.slice(0, WHERE_SHOWN)
    const extra = where.length - shown.length
    return (
      <>
        {row.terms.map((term) => (
          <RowTag key={term.id} label={termLabel(term, 'short')} />
        ))}
        {shown.map((value) => (
          <RowTag
            key={value}
            label={t('degree_courses.merged.only_in', { where: value })}
            title={where.join(', ')}
          />
        ))}
        {extra > 0 && (
          <RowTag
            label={t('degree_courses.merged.more', { count: extra })}
            title={where.join(', ')}
          />
        )}
        {row.otherYears.length > 0 && (
          <RowTag
            label={t('degree_courses.merged.also_year', {
              count: row.otherYears.length,
              years: row.otherYears
                .map((year) => (lang === 'en' ? String(year) : `${year}.º`))
                .join(', ')
            })}
            title={t('degree_courses.merged.also_year_hint')}
          />
        )}
      </>
    )
  }

  return (
    <div className="space-y-8">
      {listing.years.map(({ year, rows }) => {
        const isOpen = listing.filtering || !collapsedYears.has(year)
        return (
          <section key={year}>
            <h2
              id={yearAnchorId(year)}
              className="scroll-mt-(--sticky-offset) text-base font-semibold text-foreground md:text-lg"
            >
              <button
                type="button"
                aria-expanded={isOpen}
                disabled={listing.filtering}
                onClick={() => onYearToggle(year)}
                className="flex cursor-pointer items-center gap-1.5 text-left disabled:cursor-default"
              >
                <ChevronRight
                  aria-hidden="true"
                  className={cn(
                    'size-4 shrink-0 text-muted-foreground transition-transform',
                    isOpen && 'rotate-90'
                  )}
                />
                {yearLabel(year)}
              </button>
            </h2>
            {/* Folded, the year stays in the page, only hidden, for search
                engines */}
            <div className={cn('mt-4', !isOpen && 'hidden')}>
              {rows.map((row) =>
                row.entry.course ? (
                  <CourseRow
                    key={row.entry.key}
                    course={row.entry.course}
                    terms={[]}
                    positionInList={row.position}
                    planSection="merged"
                    filtered={listing.filtering}
                    hideOptionalTag
                    tags={tagsOf(row)}
                  />
                ) : (
                  // No page here (a dissertation, an option at another
                  // school): its name, muted, and the same tags
                  <div
                    key={row.entry.key}
                    className="flex flex-col gap-0.5 border-b border-border px-3 py-3 text-sm last:border-0 md:py-2"
                  >
                    <span className="text-muted-foreground">
                      {row.entry.name}
                    </span>
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 empty:hidden">
                      {tagsOf(row)}
                    </div>
                  </div>
                )
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
