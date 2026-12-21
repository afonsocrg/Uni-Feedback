import { requireAuth } from '@middleware'
import { AIService, PointService, StatsService } from '@services'
import { sendCourseReviewReceived } from '@services/telegram'
import { database, getDegreeReviewerDomains, perks } from '@uni-feedback/db'
import {
  courses,
  degrees,
  faculties,
  feedback,
  feedbackAnalysis,
  feedbackFull
} from '@uni-feedback/db/schema'
import {
  countWords,
  formatSchoolYearString,
  getCurrentSchoolYear,
  getLatestReviewableSchoolYear
} from '@uni-feedback/utils'
import { contentJson, OpenAPIRoute } from 'chanfana'
import { and, eq } from 'drizzle-orm'
import type { Context } from 'hono'
import { z } from 'zod'
import { AlreadyExistsError, BadRequestError, NotFoundError } from '../utils'

const FeedbackRequestSchema = z
  .object({
    schoolYear: z.number().int(),
    rating: z.number().int().min(1).max(5),
    workloadRating: z.number().int().min(1).max(5),
    comment: z.string().optional()
  })
  .strict()

export class SubmitFeedback extends OpenAPIRoute {
  schema = {
    tags: ['Feedback', 'Courses'],
    summary: 'Submit feedback about a course',
    description: 'Submit feedback about a course',
    request: {
      params: z.object({
        id: z.number()
      }),
      body: contentJson(FeedbackRequestSchema)
    },
    responses: {
      '201': {
        description: 'Feedback submitted successfully'
      },
      '400': {
        description: 'Invalid input data'
      },
      '404': {
        description: 'Course not found'
      },
      '409': {
        description: 'Feedback already exists for this course'
      }
    }
  }

  async handle(c: Context) {
    const authContext = await requireAuth(c)
    const userId = authContext.user.id
    const email = authContext.user.email
    const env = c.env as Env
    const { params, body } = await this.getValidatedData<typeof this.schema>()
    const courseId = params.id

    // Validate school year
    const currentSchoolYear = getCurrentSchoolYear()
    if (body.schoolYear > currentSchoolYear) {
      throw new BadRequestError(
        'Cannot submit feedback for a future school year'
      )
    }

    // Check if course exists
    const courseResult = await database()
      .select()
      .from(courses)
      .where(eq(courses.id, courseId))
      .limit(1)

    if (courseResult.length === 0) {
      throw new NotFoundError('Course not found')
    }
    const course = courseResult[0]

    // A discontinued course can only be reviewed for the years it ran
    if (
      body.schoolYear >
      getLatestReviewableSchoolYear(course.lastTaughtYear, currentSchoolYear)
    ) {
      throw new BadRequestError(
        `This course was last taught in ${formatSchoolYearString(course.lastTaughtYear!)}`
      )
    }

    if (!course.degreeId) {
      throw new NotFoundError('Course has no associated degree')
    }

    const degreeResult = await database()
      .select()
      .from(degrees)
      .where(eq(degrees.id, course.degreeId))
      .limit(1)

    if (degreeResult.length === 0) {
      throw new NotFoundError('Degree not found')
    }
    const degree = degreeResult[0]

    // The primary faculty: the notification below names it
    if (!degree.facultyId) {
      throw new NotFoundError('Degree has no associated faculty')
    }

    const facultyResult = await database()
      .select()
      .from(faculties)
      .where(eq(faculties.id, degree.facultyId))
      .limit(1)

    if (facultyResult.length === 0) {
      throw new NotFoundError('Faculty not found')
    }
    const faculty = facultyResult[0]

    // The email proves which school the student is at. Any school that
    // teaches the degree counts: a joint degree accepts its partners' domains
    // (skill `joint-degrees`)
    const reviewers = await getDegreeReviewerDomains(degree.id)
    const allowedSuffixes = reviewers?.emailSuffixes ?? []
    if (allowedSuffixes.length > 0) {
      const emailDomain = email.split('@')[1]?.toLowerCase()
      const isValidDomain =
        !!emailDomain && allowedSuffixes.includes(emailDomain)

      if (env.NODE_ENV !== 'development' && !isValidDomain) {
        const suffixesWithAt = allowedSuffixes.map((suffix) => `@${suffix}`)
        const errorMessage =
          suffixesWithAt.length === 1
            ? `Email must end with ${suffixesWithAt[0]}`
            : `Email must end with one of: ${suffixesWithAt.join(', ')}`

        throw new BadRequestError(errorMessage)
      }
    }

    // Check if user has already submitted feedback for this course
    const existingFeedback = await database()
      .select({
        id: feedback.id,
        courseId: feedback.courseId,
        rating: feedback.rating,
        workloadRating: feedback.workloadRating,
        comment: feedback.comment,
        schoolYear: feedback.schoolYear,
        createdAt: feedback.createdAt,
        approvedAt: feedback.approvedAt,
        updatedAt: feedback.updatedAt,
        course: {
          id: courses.id,
          name: courses.name,
          acronym: courses.acronym
        },
        degree: {
          id: degrees.id,
          name: degrees.name,
          acronym: degrees.acronym
        }
      })
      .from(feedback)
      .innerJoin(courses, eq(feedback.courseId, courses.id))
      .innerJoin(degrees, eq(courses.degreeId, degrees.id))
      .where(and(eq(feedback.userId, userId), eq(feedback.courseId, courseId)))
      .limit(1)

    if (existingFeedback.length > 0) {
      throw new AlreadyExistsError(
        'You have already submitted feedback for this course',
        { data: { feedback: existingFeedback[0] } }
      )
    }

    // Ignore empty comments
    const comment = body.comment?.trim() || null

    // Insert feedback
    const feedbackData = {
      userId: userId,
      email: userId === null ? email : null,
      schoolYear: body.schoolYear,
      courseId: courseId,
      rating: body.rating,
      workloadRating: body.workloadRating,
      comment: comment,
      originalComment: comment,
      approvedAt: new Date('1999-12-16T04:30:00.000Z') // Auto-approved marker (birthday easter egg!) Dec 16, 1999 04:30 UTC
    }

    const insertResult = await database()
      .insert(feedbackFull)
      .values(feedbackData)
      .returning()

    if (!insertResult || insertResult.length === 0 || !insertResult[0].id) {
      throw new Error('Failed to insert feedback into database')
    }

    const feedbackId = insertResult[0].id

    // For "Desbloqueaste N vantagens" below (best-effort)
    const perkPointsBefore = await perkPointsOrNull(userId)

    // Award points for feedback submission (best-effort)
    let feedbackPoints = 0
    try {
      const pointService = new PointService(env)

      // 1. Analyze comment with AI (fallback to conservative defaults on error)
      let analysis
      if (comment) {
        const aiService = new AIService(env)
        try {
          const categories = await aiService.categorizeFeedback(comment)
          const wordCount = countWords(comment)
          analysis = { ...categories, wordCount }
        } catch (aiError) {
          console.warn(
            'AI categorization failed, using conservative defaults:',
            aiError
          )
          analysis = {
            hasTeaching: false,
            hasAssessment: false,
            hasMaterials: false,
            hasTips: false,
            wordCount: countWords(comment)
          }
        }
      } else {
        analysis = {
          hasTeaching: false,
          hasAssessment: false,
          hasMaterials: false,
          hasTips: false,
          wordCount: 0
        }
      }

      // 2. Insert analysis record
      await database()
        .insert(feedbackAnalysis)
        .values({
          feedbackId,
          ...analysis
        })

      // 3. Calculate and award feedback points
      feedbackPoints = pointService.calculateFeedbackPoints(analysis)
      if (feedbackPoints > 0) {
        await pointService.awardFeedbackPoints(
          userId,
          feedbackId,
          feedbackPoints
        )
      }

      // 4. Check for referral bonus (awarded on first feedback submission)
      await pointService.checkAndAwardReferralPoints(userId)

      // 5. Reconcile the perfect-feedback giveaway bonus
      await pointService.reconcilePerfectFeedbackBonus(userId)
    } catch (pointError) {
      console.error(
        'Failed to award points for feedback:',
        feedbackId,
        pointError
      )
      // Continue - feedback was saved, points can be fixed later
    }

    const perksUnlocked = await countPerksUnlocked(userId, perkPointsBefore)

    // Best-effort: the feedback is saved, a failed notification must not turn
    // the response into a 500 (the student would retry and get a 409).
    try {
      await sendCourseReviewReceived(env, {
        id: feedbackId,
        email: email,
        schoolYear: body.schoolYear,
        degree,
        faculty,
        rating: body.rating,
        workloadRating: body.workloadRating,
        course: {
          id: course.id,
          name: course.name
        },
        comment,
        pointsEarned: feedbackPoints
      })
    } catch (notifyError) {
      console.error(
        'Failed to send the new feedback notification:',
        feedbackId,
        notifyError
      )
    }

    // Update course and degree stats (best-effort)
    try {
      const statsService = new StatsService()
      await statsService.onFeedbackApproved(courseId)
    } catch (statsError) {
      console.error(
        'Failed to update stats after feedback submission:',
        statsError
      )
    }

    return Response.json(
      {
        message: 'Feedback submitted successfully',
        feedbackId: feedbackId,
        pointsEarned: feedbackPoints,
        perksUnlocked
      },
      { status: 201 }
    )
  }
}

/** The student's perk points; null when they can't be read. */
async function perkPointsOrNull(userId: number): Promise<number | null> {
  try {
    return (await perks.getPerkPoints(userId)).points
  } catch (error) {
    console.error('[perks] Failed to read perk points:', userId, error)
    return null
  }
}

/**
 * How many perks this review unlocked, whatever gave the points (the review,
 * the invite bonus, the five complete reviews bonus). Never fails the
 * submission: 0 when unknown.
 */
async function countPerksUnlocked(
  userId: number,
  before: number | null
): Promise<number> {
  if (before === null) return 0
  const after = await perkPointsOrNull(userId)
  if (after === null) return 0
  try {
    return await perks.countNewlyUnlocked(userId, before, after)
  } catch (error) {
    console.error('[perks] Failed to count unlocked perks:', userId, error)
    return 0
  }
}
