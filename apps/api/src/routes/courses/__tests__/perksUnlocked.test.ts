import { getCurrentSchoolYear } from '@uni-feedback/utils'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createAuthenticatedUser,
  createCourse,
  createDegree,
  createFaculty,
  createLevel,
  createPromotion,
  givePoints
} from '../../../../test/helpers'
import { cleanAllTables, testEnv, withTestDb } from '../../../../test/setup'
import { app } from '../../router'

/**
 * "Desbloqueaste N vantagens" after a review (perks U4, D53). A review without
 * a comment gives 1 point and needs no AI, so the thresholds sit around it.
 */
describe('perks unlocked by a review', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  async function review(cookie: string) {
    const faculty = await createFaculty()
    const degree = await createDegree(faculty.id)
    const course = await createCourse(degree.id)
    const res = await app.request(
      `/courses/${course.id}/feedback`,
      {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolYear: getCurrentSchoolYear(),
          rating: 4,
          workloadRating: 3
        })
      },
      testEnv
    )
    expect(res.status).toBe(201)
    return res.json()
  }

  it('counts what the points crossed, and only once', async () => {
    await withTestDb(async () => {
      const first = await createLevel({ rank: 1, minPoints: 40 })
      const second = await createLevel({ rank: 2, minPoints: 150 })
      await createPromotion({ levelId: first.id })
      await createPromotion({ levelId: first.id })
      await createPromotion({ levelId: second.id })
      // Not news: nobody can claim these
      await createPromotion({ levelId: first.id, status: 'paused' })
      // Sold out: a partner's list with no codes left
      await createPromotion({ levelId: first.id, codeSource: 'partner_pool' })
      const { user, cookie } = await createAuthenticatedUser()
      await givePoints(user.id, 39)

      expect(await review(cookie)).toMatchObject({
        pointsEarned: 1,
        perksUnlocked: 2
      })
      expect(await review(cookie)).toMatchObject({ perksUnlocked: 0 })
    })
  })

  it('leaves out a perk the student already claimed', async () => {
    await withTestDb(async () => {
      const level = await createLevel({ rank: 1, minPoints: 40 })
      const promotion = await createPromotion({ levelId: level.id })
      await createPromotion({ levelId: level.id })
      const { user, cookie } = await createAuthenticatedUser()
      await givePoints(user.id, 40)
      const claim = await app.request(
        `/perks/promotions/${promotion.publicId}/claim`,
        { method: 'POST', headers: { Cookie: cookie } },
        testEnv
      )
      expect(claim.status).toBe(200)
      // Their points went down since (a review was rejected)
      await givePoints(user.id, -1)

      expect(await review(cookie)).toMatchObject({ perksUnlocked: 1 })
    })
  })

  it('answers 0 with no perks, and the profile stats carry perk points', async () => {
    await withTestDb(async () => {
      const { cookie } = await createAuthenticatedUser()
      expect(await review(cookie)).toMatchObject({ perksUnlocked: 0 })

      const res = await app.request(
        '/profile/stats',
        { headers: { Cookie: cookie } },
        testEnv
      )
      expect(res.status).toBe(200)
      expect((await res.json()).stats).toMatchObject({
        totalPoints: 1,
        perkPoints: 1
      })
    })
  })
})
