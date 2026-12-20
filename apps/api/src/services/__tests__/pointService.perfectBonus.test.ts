import {
  getPerfectFeedbackBonusSchoolYear,
  LEGACY_INSTAGRAM_BONUS_REFERENCE_ID,
  PERFECT_FEEDBACK_BONUS_POINTS,
  PERFECT_FEEDBACK_THRESHOLD,
  PointService
} from '@services/pointService'
import { database } from '@uni-feedback/db'
import { feedbackAnalysis, pointRegistry } from '@uni-feedback/db/schema'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createApprovedFeedback,
  createAuthenticatedUser,
  createCourse,
  createDegree,
  createFaculty,
  createUser
} from '../../../test/helpers'
import { cleanAllTables, testEnv, withTestDb } from '../../../test/setup'
import { app } from '../../routes/router'

/**
 * The "5 perfect feedbacks" bonus is given for every school year (perks D25),
 * one row per year, while the giveaway only counts its own year's row.
 */
describe('PointService perfect-feedback bonus, every school year', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  const giveawayYear = getPerfectFeedbackBonusSchoolYear()
  const pastYear = giveawayYear - 2

  async function setup() {
    const faculty = await createFaculty({ shortName: 'IST' })
    const degree = await createDegree(faculty.id, { acronym: 'LEIC-A' })
    const course = await createCourse(degree.id, { acronym: 'AMS' })
    return { course, pointService: new PointService(testEnv) }
  }

  /** Approved feedback with all four categories covered. */
  async function addPerfect(
    courseId: number,
    userId: number,
    schoolYear: number,
    howMany: number
  ) {
    const ids: number[] = []
    for (let i = 0; i < howMany; i++) {
      const fb = await createApprovedFeedback(courseId, { userId, schoolYear })
      await database().insert(feedbackAnalysis).values({
        feedbackId: fb.id,
        hasTeaching: true,
        hasAssessment: true,
        hasMaterials: true,
        hasTips: true,
        wordCount: 120
      })
      ids.push(fb.id)
    }
    return ids
  }

  const bonusYears = async (userId: number) =>
    (
      await database()
        .select({ referenceId: pointRegistry.referenceId })
        .from(pointRegistry)
        .where(
          and(
            eq(pointRegistry.userId, userId),
            eq(pointRegistry.sourceType, 'bonus')
          )
        )
    )
      .map((row) => row.referenceId)
      .sort()

  it('gives the bonus for a past school year', async () => {
    await withTestDb(async () => {
      const { course, pointService } = await setup()
      const user = await createUser()
      await addPerfect(course.id, user.id, pastYear, PERFECT_FEEDBACK_THRESHOLD)

      await pointService.reconcilePerfectFeedbackBonus(user.id)

      expect(await bonusYears(user.id)).toEqual([pastYear])
    })
  })

  it('gives one bonus per qualifying year, and is idempotent', async () => {
    await withTestDb(async () => {
      const { course, pointService } = await setup()
      const user = await createUser()
      await addPerfect(course.id, user.id, pastYear, PERFECT_FEEDBACK_THRESHOLD)
      await addPerfect(
        course.id,
        user.id,
        giveawayYear,
        PERFECT_FEEDBACK_THRESHOLD
      )
      // A third year below the threshold gets nothing.
      await addPerfect(
        course.id,
        user.id,
        pastYear - 1,
        PERFECT_FEEDBACK_THRESHOLD - 1
      )

      await pointService.reconcilePerfectFeedbackBonus(user.id)
      await pointService.reconcilePerfectFeedbackBonus(user.id)

      expect(await bonusYears(user.id)).toEqual([pastYear, giveawayYear])
    })
  })

  it('removes only the year that drops below the threshold', async () => {
    await withTestDb(async () => {
      const { course, pointService } = await setup()
      const user = await createUser()
      const pastIds = await addPerfect(
        course.id,
        user.id,
        pastYear,
        PERFECT_FEEDBACK_THRESHOLD
      )
      await addPerfect(
        course.id,
        user.id,
        giveawayYear,
        PERFECT_FEEDBACK_THRESHOLD
      )
      await pointService.reconcilePerfectFeedbackBonus(user.id)

      await database()
        .delete(feedbackAnalysis)
        .where(eq(feedbackAnalysis.feedbackId, pastIds[0]))
      await pointService.reconcilePerfectFeedbackBonus(user.id)

      expect(await bonusYears(user.id)).toEqual([giveawayYear])
    })
  })

  it('never touches the old Instagram bonus row', async () => {
    await withTestDb(async () => {
      const { pointService } = await setup()
      const user = await createUser()
      await database().insert(pointRegistry).values({
        userId: user.id,
        amount: 20,
        sourceType: 'bonus',
        referenceId: LEGACY_INSTAGRAM_BONUS_REFERENCE_ID
      })

      await pointService.reconcilePerfectFeedbackBonus(user.id)

      expect(await bonusYears(user.id)).toEqual([
        LEGACY_INSTAGRAM_BONUS_REFERENCE_ID
      ])
    })
  })

  it('counts only the giveaway year bonus (and Instagram) as giveaway entries', async () => {
    await withTestDb(async () => {
      const { course, pointService } = await setup()
      const { user, cookie } = await createAuthenticatedUser()
      await addPerfect(course.id, user.id, pastYear, PERFECT_FEEDBACK_THRESHOLD)
      await addPerfect(
        course.id,
        user.id,
        giveawayYear,
        PERFECT_FEEDBACK_THRESHOLD
      )
      await database().insert(pointRegistry).values({
        userId: user.id,
        amount: 20,
        sourceType: 'bonus',
        referenceId: LEGACY_INSTAGRAM_BONUS_REFERENCE_ID
      })
      await pointService.reconcilePerfectFeedbackBonus(user.id)

      const res = await app.request(
        '/profile/giveaway',
        { headers: { Cookie: cookie } },
        testEnv
      )
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        giveaway: { breakdown: { bonusPoints: number } }
      }
      expect(body.giveaway.breakdown.bonusPoints).toBe(
        PERFECT_FEEDBACK_BONUS_POINTS + 20
      )
    })
  })
})
