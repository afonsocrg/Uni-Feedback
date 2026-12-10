import type {
  CorrectionRequestField,
  CourseOffering
} from '@uni-feedback/api-client'
import type { DegreeSchool } from '@uni-feedback/db'
import { Button, cn, StarRating, WorkloadRatingDisplay } from '@uni-feedback/ui'
import { formatSchoolYearString } from '@uni-feedback/utils'
import { Clock, ExternalLink, Flag, History, Star } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { AskChatInput } from '~/components/chat/AskChatInput'
import { useLang, useTermLabel } from '~/hooks'
import { analytics, getPageName } from '~/utils/analytics'
import { getCourseFeedbackPath } from '~/utils/i18n-routes'
import { CorrectionRequestDialog, FeedbackHistogram } from '.'
import { PageHeading } from '../../common/PageHeading'
import {
  JointDegreeBadge,
  type JointSchool
} from '../../degree/JointDegreeBadge'
import { JointDegreeNote } from '../../degree/JointDegreeNote'

export interface CourseInfoCardProps {
  course: {
    id: number
    name: string
    /**
     * The English name under the title on PT pages, for courses of degrees
     * taught in English (what their students call them); null otherwise
     */
    subtitleName?: string | null
    acronym: string
    url?: string | null
    description?: string | null
    assessment?: string | null
    bibliography?: string | null
    offerings: CourseOffering[]
    ects?: number | null
    hasMandatoryExam?: boolean | null
    /** Last school year taught (2025 = 2025/2026); null = still taught */
    lastTaughtYear?: number | null
    averageRating: number
    averageWorkload: number
    totalFeedbackCount: number
    /** Feedback counts per value, index 0 = value 1 … index 4 = value 5. */
    ratingDistribution: number[]
    workloadDistribution: number[]
    degree?: {
      id: number
      name: string
      nameEn?: string | null
      acronym: string
      slug?: string | null
    } | null
    faculty?: {
      id?: number
      name: string
      shortName: string
      slug?: string | null
      logo: string | null
    } | null
    /** The degree's schools when it is a joint degree (else one or none) */
    degreeSchools?: DegreeSchool[]
    /** Its schools other than the primary, for the eyebrow's joint mark */
    jointSchools?: JointSchool[]
  }
}

export function CourseInfoCard({ course }: CourseInfoCardProps) {
  const { t } = useTranslation('course')
  const { t: tCommon } = useTranslation('common')
  const { t: tBrowse } = useTranslation('browse')
  const lang = useLang()
  const averageWorkload = Number(course.averageWorkload) || 0
  const averageRating = Number(course.averageRating) || 0
  const [correctionDialogOpen, setCorrectionDialogOpen] = useState(false)

  // `course_reviews` names the funnel step, not this component: the primary CTA
  // moved up here from <CourseReviews>, and it is still the same step. Renaming
  // it would strand the history on `feedback_form_viewed.entry_point`.
  const reviewFormUrl = useMemo(
    () => getCourseFeedbackPath(lang, course.id, 'course_reviews'),
    [lang, course.id]
  )

  const workloadLabels = tCommon('workload_ratings', {
    returnObjects: true
  }) as string[]

  // Distributions are indexed by value - 1; both histograms read best-to-worst,
  // so 5 stars and "very light" end up on top.
  const ratingRows = [5, 4, 3, 2, 1].map((value) => ({
    label: String(value),
    count: course.ratingDistribution[value - 1] ?? 0
  }))
  const workloadRows = [5, 4, 3, 2, 1].map((value) => ({
    label: workloadLabels[value - 1],
    count: course.workloadDistribution[value - 1] ?? 0
  }))

  // Workload is optional on a feedback, so it can trail the review count.
  const workloadCount = course.workloadDistribution.reduce((a, b) => a + b, 0)
  const hasFeedback = course.totalFeedbackCount > 0

  // Distinct academic terms this course is offered in, as the site labels them.
  const termLabel = useTermLabel()
  const termNames = Array.from(
    new Set(course.offerings.map((o) => termLabel(o.academicTerm, 'long')))
  )

  const examChip =
    course.hasMandatoryExam === null || course.hasMandatoryExam === undefined
      ? { label: t('info.exam_not_specified'), className: 'bg-muted' }
      : course.hasMandatoryExam
        ? {
            label: t('info.exam_mandatory'),
            className: 'bg-tint-red text-tint-red-fg'
          }
        : {
            label: t('info.exam_optional'),
            className: 'bg-tint-green text-tint-green-fg'
          }
  const facts: { label: string; className?: string }[] = [
    ...(course.ects ? [{ label: `${course.ects} ECTS` }] : []),
    ...termNames.map((name) => ({ label: name })),
    {
      label: `${t('info.exam_label')}: ${examChip.label}`,
      className: examChip.className
    }
  ]

  // The degree's full name (the breadcrumb already has its acronym), then its
  // school's acronym (the logo beside it is the school), then a joint
  // degree's mark. The mark is about the degree, so it follows its name.
  const degreeName = course.degree
    ? (lang === 'en' && course.degree.nameEn) || course.degree.name
    : null

  // A joint degree's course is shown under the degree's primary school (its
  // header and logo): the handshake mark, as in the listings, says it is
  // taught with others, and its popover names and links them, so a student
  // who came from a partner's page knows why.
  const jointSchools = course.jointSchools ?? []
  const jointMark = course.degree &&
    degreeName &&
    course.faculty?.id != null &&
    jointSchools.length > 0 && (
      <JointDegreeBadge
        schools={jointSchools}
        degreeSlug={course.degree.slug ?? null}
        pageSlug={course.faculty.slug ?? ''}
        surface="course_page"
        className="mt-0"
      >
        <JointDegreeNote
          schools={course.degreeSchools ?? []}
          currentFacultyId={course.faculty.id}
          degreeSlug={course.degree.slug ?? null}
          facultySlug={course.faculty.slug ?? null}
          lead={tBrowse('degree_page.joint.course_lead', {
            degree: degreeName
          })}
          className=""
          icon={false}
        />
      </JointDegreeBadge>
    )

  // One line: a long degree name ("Mestrado Integrado em Engenharia
  // Electrotécnica e de Computadores") ends in an ellipsis (full name on
  // hover), never the school or the mark after it
  const eyebrow = (degreeName || course.faculty) && (
    <span className="flex min-w-0 items-center">
      {degreeName && (
        <span className="min-w-0 truncate" title={degreeName}>
          {degreeName}
        </span>
      )}
      {course.faculty && (
        <span className="shrink-0 whitespace-nowrap">
          {degreeName && '\u00a0· '}
          {course.faculty.shortName}
        </span>
      )}
      {jointMark && <span className="ml-1.5 flex shrink-0">{jointMark}</span>}
    </span>
  )

  const getCurrentValue = (
    field: CorrectionRequestField
  ): string | undefined => {
    switch (field) {
      case 'name':
        return course.name
      case 'acronym':
        return course.acronym
      case 'ects':
        return course.ects?.toString()
      case 'terms':
        return termNames.length > 0 ? termNames.join(', ') : undefined
      case 'url':
        return course.url ?? undefined
      case 'has_mandatory_exam':
        return course.hasMandatoryExam?.toString()
      case 'description':
        return course.description ?? undefined
      case 'assessment':
        return course.assessment ?? undefined
      case 'bibliography':
        return course.bibliography ?? undefined
      default:
        return undefined
    }
  }

  return (
    <div>
      <header>
        <PageHeading
          school={course.faculty ?? undefined}
          eyebrow={eyebrow || undefined}
          title={course.name}
        >
          {course.subtitleName && (
            <p
              lang="en"
              className="mt-0.5 text-sm text-muted-foreground sm:text-base"
            >
              {course.subtitleName}
            </p>
          )}
          {/* Identity and actions */}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:gap-x-4 sm:text-sm">
            <span className="text-muted-foreground font-medium">
              {course.acronym}
            </span>
            {course.url && (
              <a
                href={course.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primaryBlue hover:underline inline-flex items-center gap-1.5"
              >
                {t('info.course_page')}
                <ExternalLink className="size-3.5" />
              </a>
            )}
            <button
              onClick={() => {
                analytics.correction.dialogOpened({
                  courseId: course.id,
                  entryPoint: 'course_info_card'
                })
                setCorrectionDialogOpen(true)
              }}
              className="text-muted-foreground hover:text-foreground hover:underline cursor-pointer inline-flex items-center gap-1.5"
            >
              <Flag className="size-3.5" />
              {t('info.suggest_correction')}
            </button>
          </div>
        </PageHeading>

        {/* Said before any fact, so nobody reads the page as a course they
            can still take. The reviews and the feedback form stay: students
            who took it can still review the years it ran. */}
        {course.lastTaughtYear != null && (
          <p className="mt-4 flex items-start gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
            <History className="mt-0.5 size-4 flex-shrink-0" />
            {t('info.no_longer_taught', {
              year: formatSchoolYearString(course.lastTaughtYear)
            })}
          </p>
        )}

        {/* Course facts, as chips like the degree page's */}
        <ul className="mt-3 flex flex-wrap gap-1.5 sm:mt-4 sm:gap-2">
          {facts.map((fact) => (
            <li
              key={fact.label}
              className={cn(
                'whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs sm:px-3 sm:py-1 sm:text-sm',
                fact.className ?? 'bg-muted text-foreground'
              )}
            >
              {fact.label}
            </li>
          ))}
        </ul>
      </header>

      <div>
        {/* Stats Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:gap-8 mt-5 sm:mt-6">
          {/* Feedback Stat */}
          <div className="flex items-start gap-2">
            <Star className="size-4 mt-0.5 text-muted-foreground flex-shrink-0 sm:size-5" />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-medium text-foreground sm:text-sm">
                {t('info.overall_label')}
              </div>
              {hasFeedback ? (
                <div className="flex items-center gap-4 mt-2">
                  <FeedbackHistogram
                    rows={ratingRows}
                    labelClassName="w-2 text-right"
                    className="flex-1 min-w-0"
                  />
                  <div className="flex flex-col items-center gap-0.5 flex-shrink-0 w-24">
                    <span className="text-2xl font-semibold leading-none tabular-nums sm:text-3xl">
                      {averageRating.toFixed(1)}
                    </span>
                    <StarRating value={averageRating} showHalfStars size="sm" />
                    <span className="text-[11px] text-muted-foreground">
                      {t('info.ratings_count', {
                        count: course.totalFeedbackCount
                      })}
                    </span>
                  </div>
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {t('info.no_reviews')}
                </span>
              )}
            </div>
          </div>

          {/* Workload Stat */}
          <div className="flex items-start gap-2">
            <Clock className="size-4 mt-0.5 text-muted-foreground flex-shrink-0 sm:size-5" />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-medium text-foreground sm:text-sm">
                {t('info.workload_label')}
              </div>
              {averageWorkload ? (
                <div className="flex items-center gap-4 mt-2">
                  <FeedbackHistogram
                    rows={workloadRows}
                    labelClassName="w-[4.5rem]"
                    className="flex-1 min-w-0"
                  />
                  <div className="flex flex-col items-center gap-1 flex-shrink-0 w-24">
                    <WorkloadRatingDisplay
                      rating={averageWorkload}
                      label={workloadLabels[Math.round(averageWorkload) - 1]}
                    />
                    <span className="text-[11px] text-muted-foreground">
                      {t('info.ratings_count', { count: workloadCount })}
                    </span>
                  </div>
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">--</span>
              )}
            </div>
          </div>
        </div>

        {/* Primary CTA */}
        <div className="mt-5 flex flex-wrap items-center gap-2 max-sm:flex-col max-sm:items-stretch sm:mt-6">
          <Button asChild className="text-white max-sm:w-full">
            <Link
              to={reviewFormUrl}
              // The form is noindex: one per course, ~8k near-identical pages.
              // Not following it keeps crawl budget on the course pages.
              rel="nofollow"
              onClick={() => {
                // Same historical name as `?from=course_reviews` above.
                analytics.navigation.feedbackFormLinkClicked({
                  source: 'course_page_cta',
                  referrerPage: getPageName(window.location.pathname),
                  courseId: course.id
                })
              }}
            >
              {t('reviews.give_feedback')}
            </Link>
          </Button>
          {/* Beside the primary CTA rather than in the title row: this is an
              action, and it belongs where the page's other action already is.
              A box rather than a button, so the question is asked here and
              the chat opens already answering it. */}
          <AskChatInput
            source="course_page"
            // The full name, not the acronym: "sobre SIRS" reads as jargon,
            // and this also names the chat it opens.
            name={course.name}
            courseId={course.id}
            className="min-w-64 flex-1 max-sm:w-full"
          />
        </div>
      </div>

      <CorrectionRequestDialog
        courseId={course.id}
        courseName={course.name}
        getCurrentValue={getCurrentValue}
        open={correctionDialogOpen}
        onOpenChange={setCorrectionDialogOpen}
        entryPoint="course_info_card"
      />
    </div>
  )
}
