import {
  type CourseSearchResult,
  type FeedbackCategories
} from '@uni-feedback/api-client'
import {
  Badge,
  EditableStarRating,
  EditableWorkloadRatingPills,
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage
} from '@uni-feedback/ui'
import {
  formatSchoolYearString,
  getLatestReviewableSchoolYear
} from '@uni-feedback/utils'
import { Loader2, Lock, Send } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type UseFormReturn } from 'react-hook-form'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ChangeCourseDialog, FeedbackDraftDialog } from '~/components'
import { AuthenticatedButton } from '~/components/common'
import { CommentSection } from '~/components/feedback/CommentSection'
import { FeedbackPointsProgress } from '~/components/feedback/FeedbackPointsProgress'
import { useFeedbackDraft, useLang } from '~/hooks'
import type { FeedbackFormData } from '~/routes/feedback.new'
import { cn } from '~/utils'
import { analytics } from '~/utils/analytics'
import { getCourseFeedbackPath, getLocalePath } from '~/utils/i18n-routes'

interface CourseWithDetails {
  id: number
  name: string
  acronym: string
  /** Last school year taught (2025 = 2025/2026); null = still taught */
  lastTaughtYear?: number | null
  degree: {
    id: number
    name: string
    acronym: string
    faculty: {
      id: number
      name: string
      shortName: string
      emailSuffixes?: string[]
    }
    /** Emails accepted for a review: every school that teaches the degree (a joint degree's partners too) */
    allowedEmailSuffixes?: string[]
  }
}

interface CourseSpecificFeedbackFormProps {
  course: CourseWithDetails
  form: UseFormReturn<FeedbackFormData>
  onSubmit: (values: FeedbackFormData) => Promise<void>
  isSubmitting: boolean
}

export function CourseSpecificFeedbackForm({
  course,
  form,
  onSubmit,
  isSubmitting
}: CourseSpecificFeedbackFormProps) {
  const { t } = useTranslation('feedback')
  const { t: tCommon } = useTranslation('common')
  const lang = useLang()

  // Workload input type state for debug panel (disabled for production)
  // const [workloadInputType, setWorkloadInputType] =
  //   useState<WorkloadInputType>('chips')

  // Draft management
  const { existingDraft, isLoaded, saveDraft, clearDraft } = useFeedbackDraft()
  const [showDraftDialog, setShowDraftDialog] = useState(false)
  const [hasDismissedDraft, setHasDismissedDraft] = useState(false)
  const [enableAutoSave, setEnableAutoSave] = useState(false)

  // Live category detection from the comment, drives the points preview
  const [categories, setCategories] = useState<FeedbackCategories | null>(null)

  // Local course state for changing course without navigation
  const [currentCourse, setCurrentCourse] = useState<CourseWithDetails>(course)
  const [showChangeCourseDialog, setShowChangeCourseDialog] = useState(false)

  // Handle course change from dialog
  const handleChangeCourse = useCallback(
    (selectedCourse: CourseSearchResult) => {
      // Track the course change
      analytics.feedback.courseChanged({
        fromCourseId: currentCourse.id,
        toCourseId: selectedCourse.id
      })

      // Transform CourseSearchResult to CourseWithDetails format
      const newCourse: CourseWithDetails = {
        id: selectedCourse.id,
        name: selectedCourse.name,
        acronym: selectedCourse.acronym,
        lastTaughtYear: selectedCourse.lastTaughtYear,
        degree: {
          id: selectedCourse.degree.id,
          name: selectedCourse.degree.name,
          acronym: selectedCourse.degree.acronym,
          faculty: {
            id: selectedCourse.faculty.id,
            name: selectedCourse.faculty.name,
            shortName: selectedCourse.faculty.shortName
            // emailSuffixes not available from search - auth modal handles this gracefully
          }
        }
      }

      // Update local course state
      setCurrentCourse(newCourse)

      // Update form's courseId field
      form.setValue('courseId', newCourse.id)

      // Shallow URL update without triggering navigation/reload
      window.history.pushState(
        null,
        '',
        getCourseFeedbackPath(lang, newCourse.id)
      )
    },
    [currentCourse.id, form, lang]
  )

  // Watch form values for draft saving (comment is handled separately to avoid re-renders)
  const rating = form.watch('rating')
  const workloadRating = form.watch('workloadRating')
  const selectedSchoolYear = form.watch('schoolYear')

  // Funnel instrumentation: the form view and submit-click events already fire
  // (route level), but the two steps in between were dark. These fill in
  // `feedback_form_ratings_entered` and `feedback_form_comment_entered` so the
  // drop-off between viewing the form and clicking submit is visible. Each is a
  // funnel milestone, so it fires once per form instance, not on every edit.
  const ratingsTrackedRef = useRef(false)
  const commentTrackedRef = useRef(false)

  // The last five school years the course could have been taken in. For a
  // course no longer taught they end at its last edition (the API refuses
  // later years too).
  const lastTaughtYear = currentCourse.lastTaughtYear ?? null
  const schoolYears = useMemo(() => {
    const latest = getLatestReviewableSchoolYear(lastTaughtYear)
    return Array.from({ length: 5 }, (_, i) => latest - i)
  }, [lastTaughtYear])

  // Switching to a course that ended earlier can strand the chosen year
  useEffect(() => {
    const chosen = form.getValues('schoolYear')
    if (chosen !== undefined && !schoolYears.includes(chosen)) {
      form.resetField('schoolYear')
    }
  }, [schoolYears, form])

  // Show draft recovery dialog on mount if draft exists AND form is empty
  // If form has content, just enable auto-save (user is working on new feedback)
  useEffect(() => {
    if (existingDraft && !hasDismissedDraft) {
      // Check if current form is empty
      const currentComment = form.getValues('comment') || ''
      const isFormEmpty =
        rating === 0 &&
        workloadRating === 0 &&
        currentComment.trim().length === 0

      if (isFormEmpty) {
        setShowDraftDialog(true)
      } else {
        // Form has content, enable auto-save without showing dialog
        setEnableAutoSave(true)
        setHasDismissedDraft(true)
      }
    } else if (!existingDraft) {
      setEnableAutoSave(true)
    }
  }, [existingDraft, hasDismissedDraft, rating, workloadRating, form])

  // Fire the ratings step once the student has set both ratings (the section is
  // complete). Firing on "both set" rather than either means a student who sets
  // a star but abandons at workload shows up as a drop between school year and
  // ratings, which is the region we'd want to look at next.
  useEffect(() => {
    if (!ratingsTrackedRef.current && rating > 0 && workloadRating > 0) {
      ratingsTrackedRef.current = true
      analytics.feedback.ratingsEntered({ rating, workloadRating })
    }
  }, [rating, workloadRating])

  // Auto-save draft when school year/rating/workload changes
  // Comment changes are handled separately by CommentSection to avoid re-renders
  useEffect(() => {
    if (
      enableAutoSave &&
      (rating > 0 || workloadRating > 0 || selectedSchoolYear !== undefined)
    ) {
      // Get current comment value without watching it
      const currentComment = form.getValues('comment') || ''
      saveDraft({
        rating,
        workloadRating,
        comment: currentComment,
        schoolYear: selectedSchoolYear
      })
    }
  }, [
    rating,
    workloadRating,
    selectedSchoolYear,
    saveDraft,
    enableAutoSave,
    form
  ])

  // Callback for when comment changes (debounced in CommentSection)
  const handleCommentChange = useCallback(
    (comment: string) => {
      // Comment step of the funnel: fire the first time the field holds real
      // text. `comment` is debounced HTML from the editor, so an empty editor is
      // "<p></p>"; strip tags before deciding it's non-empty.
      if (
        !commentTrackedRef.current &&
        comment.replace(/<[^>]*>/g, '').trim().length > 0
      ) {
        commentTrackedRef.current = true
        analytics.feedback.commentEntered({ commentLength: comment.length })
      }

      if (enableAutoSave) {
        saveDraft({
          rating: form.getValues('rating'),
          workloadRating: form.getValues('workloadRating'),
          comment,
          schoolYear: form.getValues('schoolYear')
        })
      }
    },
    [enableAutoSave, saveDraft, form]
  )

  // Handle draft restoration
  const handleRestoreDraft = () => {
    if (existingDraft) {
      form.setValue('rating', existingDraft.rating)
      form.setValue('workloadRating', existingDraft.workloadRating)
      form.setValue('comment', existingDraft.comment)
      // The student picked this year themselves, so restoring it keeps the
      // "no default year" rule. Skip years that have left the picker.
      if (
        existingDraft.schoolYear !== undefined &&
        schoolYears.includes(existingDraft.schoolYear)
      ) {
        form.setValue('schoolYear', existingDraft.schoolYear)
      }
    }
    setShowDraftDialog(false)
    setHasDismissedDraft(true)
    setEnableAutoSave(true) // Enable auto-save after restoring
  }

  // Handle draft discard
  const handleDiscardDraft = () => {
    clearDraft()
    setShowDraftDialog(false)
    setHasDismissedDraft(true)
    // Enable auto-save after discarding
    setEnableAutoSave(true)
  }

  // The submit button sits below the comment box, so the errors it raises are
  // off-screen. Bring the first one into view, once React has rendered it.
  const formRef = useRef<HTMLFormElement>(null)
  const scrollToFirstError = () => {
    requestAnimationFrame(() => {
      formRef.current
        ?.querySelector('[aria-invalid="true"]')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }

  // Wrap onSubmit to clear draft on successful submission
  const handleSubmit = async (values: FeedbackFormData) => {
    await onSubmit(values)
    // Clear draft only after successful submission
    clearDraft()
  }

  return (
    <main className="container mx-auto px-4 py-4 md:py-8 max-w-2xl min-h-screen">
      <Form {...form}>
        <div>
          {/* Header - Course Context */}
          <div className="mb-6 pb-4 border-b border-border">
            <div className="text-xs text-muted-foreground mt-0.5">
              {currentCourse.degree.faculty.shortName} ·{' '}
              {currentCourse.degree.name}
            </div>
            <div className="font-medium text-foreground text-[13px]">
              {currentCourse.name}
            </div>
            <div className="flex items-center justify-end gap-4 mt-1">
              <button
                type="button"
                onClick={() => setShowChangeCourseDialog(true)}
                className="text-xs text-primaryBlue hover:text-primaryBlue/80 whitespace-nowrap cursor-pointer"
              >
                {t('form.change_course')}
              </button>
            </div>
          </div>

          <form
            ref={formRef}
            onSubmit={form.handleSubmit(handleSubmit, scrollToFirstError)}
            className="space-y-8"
          >
            {/* Main Feedback Section */}
            <div className="space-y-6">
              {/* Ratings Section */}
              <div className="flex flex-col gap-6">
                {/* School Year */}
                <FormField
                  control={form.control}
                  name="schoolYear"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-base font-medium text-foreground">
                        {t('form.school_year_label')}
                      </FormLabel>
                      {/* <p className="text-sm text-muted-foreground">
                        {t('form.school_year_help')}
                      </p> */}
                      {lastTaughtYear !== null && (
                        <p className="text-sm text-muted-foreground">
                          {t('form.school_year_last_taught', {
                            year: formatSchoolYearString(lastTaughtYear)
                          })}
                        </p>
                      )}
                      <FormControl>
                        <div className="flex flex-wrap gap-2 pt-2">
                          {schoolYears.map((year) => {
                            const isSelected = field.value === year
                            return (
                              <button
                                key={year}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => {
                                  field.onChange(year)
                                  analytics.feedback.schoolYearSelected({
                                    courseId: currentCourse.id,
                                    schoolYear: year
                                  })
                                }}
                                className="cursor-pointer"
                              >
                                <Badge
                                  variant={isSelected ? 'default' : 'secondary'}
                                  className={cn(
                                    'px-2.5 py-0.5 text-xs transition-colors',
                                    isSelected
                                      ? 'border-transparent bg-brand-solid text-white hover:bg-brand-solid/90'
                                      : 'border-border bg-muted text-muted-foreground hover:bg-muted/80'
                                  )}
                                >
                                  {formatSchoolYearString(year, {
                                    yearFormat: 'short'
                                  })}
                                </Badge>
                              </button>
                            )
                          })}
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Overall Rating */}
                <FormField
                  control={form.control}
                  name="rating"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-base font-medium text-foreground">
                        {t('form.rating_label')}
                        <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <div className="pt-2">
                          <EditableStarRating
                            value={field.value}
                            onChange={field.onChange}
                            size="lg"
                            labelFunction={(rating) =>
                              (
                                t('form.star_ratings', {
                                  returnObjects: true
                                }) as string[]
                              )[rating - 1] ?? ''
                            }
                          />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Workload Rating */}
                <FormField
                  control={form.control}
                  name="workloadRating"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-base font-medium text-foreground">
                        {t('form.workload_label')}
                        <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <div className="pt-2">
                          <EditableWorkloadRatingPills
                            value={field.value}
                            onChange={field.onChange}
                            labels={
                              tCommon('workload_ratings', {
                                returnObjects: true
                              }) as string[]
                            }
                          />
                          {/* Other input types (disabled for production):
                          <EditableWorkloadRatingSegmented value={field.value} onChange={field.onChange} size="sm" />
                          <EditableWorkloadRatingDropdown value={field.value} onChange={field.onChange} size="sm" />
                          <EditableWorkloadRatingList value={field.value} onChange={field.onChange} />
                          <EditableWorkloadRatingBars value={field.value} onChange={field.onChange} />
                          <EditableWorkloadRatingSlider value={field.value} onChange={field.onChange} />
                          <EditableWorkloadRatingScale value={field.value} onChange={field.onChange} size="lg" />
                          */}
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Comment Section - Always visible */}
              <div>
                <CommentSection
                  control={form.control}
                  onDebouncedChange={handleCommentChange}
                  onCategoriesChange={setCategories}
                />
              </div>

              {/* Points preview - grows as the comment covers more categories */}
              <FeedbackPointsProgress
                categories={categories}
                courseId={currentCourse.id}
              />
            </div>

            {/* Submit Button */}
            <div className="pt-2">
              <AuthenticatedButton
                type="submit"
                className="w-full"
                disabled={isSubmitting}
                // Show what's missing before asking a signed-out student to sign
                // in. Validating through handleSubmit (not trigger) counts as a
                // submit, so the errors clear as soon as each field is fixed.
                beforeAuth={async () => {
                  let isValid = false
                  await form.handleSubmit(() => {
                    isValid = true
                  }, scrollToFirstError)()
                  return isValid
                }}
                authModalProps={{
                  allowedEmailSuffixes:
                    currentCourse.degree.allowedEmailSuffixes ??
                    currentCourse.degree.faculty.emailSuffixes,
                  universityName: currentCourse.degree.faculty.shortName,
                  title: t('form.auth_title'),
                  description: (
                    <Trans
                      i18nKey="form.auth_desc"
                      ns="feedback"
                      components={[
                        <span className="font-medium text-foreground" />
                      ]}
                    />
                  ),
                  successDescription: t('form.auth_success_desc'),
                  trigger: 'feedback_submission',
                  courseId: currentCourse.id
                }}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    <span>{t('form.submitting')}</span>
                  </>
                ) : (
                  <>
                    <Send className="size-4" />
                    <span>{t('form.submit')}</span>
                  </>
                )}
              </AuthenticatedButton>

              {/* Said before the click, not only in the login dialog: students
                  who worry about being identified decide here */}
              <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground text-center mt-3">
                <Lock className="size-3.5 shrink-0" />
                <span>{t('form.anonymity_note')}</span>
              </p>

              <p className="text-xs text-muted-foreground text-center mt-2">
                {t('form.terms_prefix')}{' '}
                <Link
                  to={getLocalePath('terms', lang)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primaryBlue hover:text-primaryBlue/80 underline"
                >
                  {t('form.terms_link')}
                </Link>{' '}
                {t('form.terms_conjunction')}{' '}
                <Link
                  to={getLocalePath('privacy', lang)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primaryBlue hover:text-primaryBlue/80 underline"
                >
                  {t('form.privacy_link')}
                </Link>
                .
              </p>
            </div>
          </form>
        </div>
      </Form>

      {/* Draft Recovery Dialog - only render after client-side load */}
      {isLoaded && existingDraft && (
        <FeedbackDraftDialog
          open={showDraftDialog}
          draftTimestamp={existingDraft.timestamp}
          rating={existingDraft.rating}
          workloadRating={existingDraft.workloadRating}
          comment={existingDraft.comment}
          schoolYear={existingDraft.schoolYear}
          onRestore={handleRestoreDraft}
          onDiscard={handleDiscardDraft}
        />
      )}

      {/* Debug Panel - Disabled for production
      <WorkloadInputDebugPanel
        value={workloadInputType}
        onChange={setWorkloadInputType}
      />
      */}

      {/* Change Course Dialog */}
      <ChangeCourseDialog
        open={showChangeCourseDialog}
        onOpenChange={setShowChangeCourseDialog}
        currentCourseId={currentCourse.id}
        onCourseSelect={handleChangeCourse}
      />
    </main>
  )
}
