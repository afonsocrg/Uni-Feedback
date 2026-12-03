import { Button, StarRating, WorkloadRatingDisplay } from '@uni-feedback/ui'
import { getRelativeTime } from '@uni-feedback/utils'
import { Dumbbell, Flag, GraduationCap, Pencil } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import {
  FeedbackMarkdown,
  FeedbackShareButton,
  HelpfulVoteButton,
  ReportFeedbackDialog,
  Tooltip
} from '~/components'
import { useLang, useWorkloadLabel } from '~/hooks'
import { hasText } from '~/lib/textUtils'
import { cn } from '~/utils'
import { analytics } from '~/utils/analytics'
import { getFeedbackEditPath } from '~/utils/i18n-routes'

export interface CourseFeedback {
  id: number
  courseId: number
  rating: number
  workloadRating: number | null
  comment: string | null
  createdAt: Date | string | null
  schoolYear?: number | null
  isFromDifferentCourse: number
  helpfulVoteCount: number
  hasVoted: boolean
  /** Whether the logged-in student wrote this review. Resolved server-side in
   *  the course loader, so no user id ever reaches the browser. */
  isOwn: boolean
  degree: {
    id: number
    name: string
    acronym: string
  }
}

interface CoursePageFeedbackCardProps {
  feedback: CourseFeedback
}

export function CoursePageFeedbackCard({
  feedback
}: CoursePageFeedbackCardProps) {
  const { t } = useTranslation('course')
  const lang = useLang()
  const workloadLabel = useWorkloadLabel()
  const [isExpanded, setIsExpanded] = useState(false)
  const [isReportDialogOpen, setIsReportDialogOpen] = useState(false)
  const [isHighlighted, setIsHighlighted] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const hasBeenViewedRef = useRef(false)

  const comment = hasText(feedback.comment) ? feedback.comment : null
  const commentRef = useRef<HTMLDivElement>(null)
  // Whether the clamped comment hides anything. Until measured on the client,
  // a length guess, so the server render rarely has to add or drop the button.
  const [isLongComment, setIsLongComment] = useState(
    (comment?.length ?? 0) > 300
  )
  const relativeTime = feedback.createdAt
    ? getRelativeTime(new Date(feedback.createdAt), lang)
    : ''

  const feedbackAnchorId = `feedback-${feedback.id}`

  // Scroll to and highlight feedback if it matches the URL anchor
  useEffect(() => {
    const hash = window.location.hash

    if (hash === `#${feedbackAnchorId}` && cardRef.current) {
      cardRef.current.scrollIntoView({
        behavior: 'instant',
        block: 'center'
      })
      setIsHighlighted(true)

      // Remove highlight after 3 seconds
      setTimeout(() => {
        setIsHighlighted(false)
      }, 3000)
    }
  }, [feedback.id, feedbackAnchorId])

  // The clamp is in lines, and lines depend on the width, so measure whether
  // the collapsed comment overflows, and again whenever the card resizes.
  useEffect(() => {
    const el = commentRef.current
    if (!el || isExpanded) return
    const measure = () =>
      setIsLongComment(el.scrollHeight > el.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [comment, isExpanded])

  // Track when feedback item becomes visible (intersection observer)
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !hasBeenViewedRef.current) {
          analytics.feedback.itemViewed({
            feedbackId: feedback.id,
            courseId: feedback.courseId
          })
          hasBeenViewedRef.current = true
        }
      },
      { threshold: 0.5 } // Trigger when 50% of card is visible
    )

    const card = cardRef.current
    if (card) {
      observer.observe(card)
    }

    return () => {
      if (card) {
        observer.unobserve(card)
      }
    }
  }, [feedback.id, feedback.courseId])

  // Shared by both header layouts below, so the two never drift apart.
  const workload = feedback.workloadRating ? (
    <div
      // The badge hugs its label, but the box holding it is fixed once the row
      // is horizontal, so the degree chip starts at the same x on every card.
      // 176px clears the widest label ("Muito pesada", 162px).
      className="inline-flex items-center py-1 text-xs text-muted-foreground font-medium sm:w-44 sm:px-3"
    >
      {/* The dumbbell, as on the course list, stands in for "Carga:". The
          word stays for screen readers. */}
      <Dumbbell
        aria-hidden="true"
        className="mr-1.5 size-3.5 shrink-0 text-muted-foreground/60"
      />
      <span className="sr-only">{t('card.workload_prefix')}</span>
      <WorkloadRatingDisplay
        rating={feedback.workloadRating}
        label={workloadLabel(feedback.workloadRating)}
      />
    </div>
  ) : null

  const degreeChip = feedback.isFromDifferentCourse ? (
    <Tooltip
      content={t('card.from_different_course', {
        degreeName: feedback.degree.name
      })}
    >
      <div className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium border border-tint-blue-border bg-tint-blue text-tint-blue-fg">
        <GraduationCap className="w-3 h-3 mr-1.5" />
        {feedback.degree.acronym}
      </div>
    </Tooltip>
  ) : null

  // Only the author sees this, and only because the server said so. Sits with
  // the other footer actions; a rating-only card has no footer, so there it
  // falls back to the header, next to the date.
  //
  // Not wrapped in <Tooltip>: that trigger is a <button>, and an <a> inside a
  // button is invalid markup, so the label rides on title/aria-label instead.
  const editLink = feedback.isOwn ? (
    <Button
      asChild
      variant="ghost"
      size="sm"
      className="h-8 px-2 text-muted-foreground hover:text-muted-foreground"
    >
      <Link
        to={getFeedbackEditPath(lang, feedback.id)}
        title={t('card.edit')}
        aria-label={t('card.edit')}
        onClick={() =>
          analytics.feedback.editClicked({
            feedbackId: feedback.id,
            courseId: feedback.courseId,
            surface: 'course_page'
          })
        }
      >
        <Pencil className="size-4" />
      </Link>
    </Button>
  ) : null

  const timestamp = (
    <div className="flex items-center gap-2">
      {!comment && editLink}
      <p className="text-xs text-muted-foreground">{relativeTime}</p>
    </div>
  )

  return (
    <div
      id={feedbackAnchorId}
      ref={cardRef}
      className={cn(
        'bg-card rounded-xl shadow-[0px_4px_20px_rgba(0,0,0,0.05)]',
        'hover:shadow-[0px_6px_24px_rgba(0,0,0,0.08)] transition-all duration-500',
        // A rating-only card is a single row of chips, so it drops the footer
        // actions and the padding that a comment would need.
        comment ? 'p-4 mb-4 sm:p-5' : 'px-4 py-3 mb-3 sm:px-5',
        isHighlighted &&
          'ring-2 ring-primaryBlue ring-offset-2 shadow-[0px_8px_32px_rgba(35,114,159,0.15)]'
      )}
    >
      {/* Header with rating and date */}
      <div className={comment ? 'mb-3' : ''}>
        {comment ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:gap-x-3">
              <StarRating value={feedback.rating} size="sm-md" />
              {workload}
              {degreeChip}
            </div>
            {timestamp}
          </div>
        ) : (
          /* A rating-only card is short enough to fit one desktop row. On mobile
             it becomes a 2x2 grid: stars / workload above, degree / date below. */
          <div
            className={cn(
              'grid grid-cols-[auto_1fr] items-center gap-y-2',
              'sm:flex sm:flex-wrap sm:items-center sm:gap-x-3'
            )}
          >
            <StarRating value={feedback.rating} size="sm-md" />
            {workload && (
              <div className="col-start-2 row-start-1 justify-self-end sm:col-start-auto sm:row-start-auto sm:justify-self-auto">
                {workload}
              </div>
            )}
            {degreeChip && (
              <div className="col-start-1 row-start-2 sm:col-start-auto sm:row-start-auto">
                {degreeChip}
              </div>
            )}
            <div
              className={cn(
                'col-start-2 justify-self-end',
                // Row 1 is only free when nothing else claims it: the workload
                // sits there, and the degree chip forces a second row anyway.
                degreeChip || workload ? 'row-start-2' : 'row-start-1',
                'sm:col-start-auto sm:row-start-auto sm:ml-auto'
              )}
            >
              {timestamp}
            </div>
          </div>
        )}
      </div>

      {/* Comment section */}
      {comment && (
        <div className="max-w-none text-sm leading-relaxed text-foreground sm:text-base">
          {/* Collapsed by lines, fewer on phones where a line holds less. The
              full text is always in the page, so search engines read it all. */}
          <div
            ref={commentRef}
            className={cn(!isExpanded && 'line-clamp-5 sm:line-clamp-7')}
          >
            <FeedbackMarkdown>{comment}</FeedbackMarkdown>
          </div>
          {isLongComment && (
            <Button
              variant="link"
              size="sm"
              onClick={() => setIsExpanded(!isExpanded)}
              className="mt-1 p-0 h-auto text-sm"
            >
              {isExpanded ? t('card.show_less') : t('card.show_more')}
            </Button>
          )}
        </div>
      )}

      {/* Footer with actions. There is nothing to vote on, share, or report
          on a review with no comment, so rating-only cards omit it. */}
      {comment && (
        <>
          <div className="mt-3 pt-2 border-t border-border flex items-center justify-between">
            <HelpfulVoteButton
              feedbackId={feedback.id}
              initialVoteCount={feedback.helpfulVoteCount}
              initialHasVoted={feedback.hasVoted}
            />
            <div className="flex items-center gap-1">
              {editLink}
              <FeedbackShareButton
                feedbackId={feedback.id}
                courseId={feedback.courseId}
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsReportDialogOpen(true)}
                className="h-8 px-2 text-muted-foreground hover:text-muted-foreground"
                title={t('card.report.label')}
                aria-label={t('card.report.label')}
              >
                <Flag className="size-4" />
              </Button>
            </div>
          </div>

          <ReportFeedbackDialog
            feedback={feedback}
            open={isReportDialogOpen}
            onOpenChange={setIsReportDialogOpen}
          />
        </>
      )}
    </div>
  )
}
