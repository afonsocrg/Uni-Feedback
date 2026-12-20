import { DatabaseContext, database, perks } from '@uni-feedback/db'
import * as schema from '@uni-feedback/db/schema'
import { claims, partnerCodes } from '@uni-feedback/db/schema'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createLevel,
  createPromotion,
  createUser,
  givePoints
} from '../../../test/helpers'
import { cleanAllTables, withTestDb } from '../../../test/setup'

/** Claiming a promotion: one transaction, locked per promotion (perks D38, D65). */
describe('perks claimPromotion', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  /** A student with enough points for level 1 (40). */
  async function student(points = 60) {
    const user = await createUser()
    if (points > 0) await givePoints(user.id, points)
    return user
  }

  async function addPoolCodes(promotionId: number, codes: string[]) {
    await database()
      .insert(partnerCodes)
      .values(codes.map((code) => ({ promotionId, code })))
  }

  it('gives a new code of ours, and the same claim on a second press', async () => {
    await withTestDb(async () => {
      const promotion = await createPromotion()
      const user = await student()

      const first = await perks.claimPromotion(user.id, promotion.id)
      const second = await perks.claimPromotion(user.id, promotion.id)

      expect(first.result).toBe('claimed')
      expect(second.result).toBe('claimed')
      if (first.result !== 'claimed' || second.result !== 'claimed') return
      expect(first.isNew).toBe(true)
      expect(second.isNew).toBe(false)
      expect(first.claim.code).toMatch(/^[2-9A-HJ-NP-Z]{6}$/)
      expect(second.claim).toEqual(first.claim)
    })
  })

  it('gives a partner_shared claim no code of its own', async () => {
    await withTestDb(async () => {
      const promotion = await createPromotion({
        codeSource: 'partner_shared',
        sharedCode: 'UNIFEEDBACK15'
      })
      const user = await student()

      const result = await perks.claimPromotion(user.id, promotion.id)

      expect(result.result).toBe('claimed')
      if (result.result !== 'claimed') return
      expect(result.claim.code).toBeNull()
      const [codes] = await perks.getStudentClaims(user.id)
      expect(codes.code).toBe('UNIFEEDBACK15')
    })
  })

  it('hands out pool codes in order, and refuses when the pool is empty', async () => {
    await withTestDb(async () => {
      const promotion = await createPromotion({
        codeSource: 'partner_pool',
        maxClaims: 10
      })
      await addPoolCodes(promotion.id, ['EH-1', 'EH-2'])
      const [a, b, c] = [await student(), await student(), await student()]

      await perks.claimPromotion(a.id, promotion.id)
      await perks.claimPromotion(b.id, promotion.id)
      const third = await perks.claimPromotion(c.id, promotion.id)

      expect((await perks.getStudentClaims(a.id))[0].code).toBe('EH-1')
      expect((await perks.getStudentClaims(b.id))[0].code).toBe('EH-2')
      expect(third).toEqual({ result: 'sold_out' })
    })
  })

  it.each([
    ['a missing promotion', 'not_found'],
    ['a draft', 'unavailable'],
    ['a paused promotion', 'unavailable'],
    ['an ended promotion', 'ended'],
    ['a promotion not started', 'unavailable'],
    ['a full cap', 'sold_out'],
    ['not enough points', 'locked']
  ])('refuses %s', async (situation, expected) => {
    await withTestDb(async () => {
      const yesterday = new Date(Date.now() - 86_400_000)
      const tomorrow = new Date(Date.now() + 86_400_000)
      const promotion = await createPromotion(
        situation === 'a draft'
          ? { status: 'draft' }
          : situation === 'a paused promotion'
            ? { status: 'paused' }
            : situation === 'an ended promotion'
              ? { expiresAt: yesterday }
              : situation === 'a promotion not started'
                ? { startsAt: tomorrow }
                : situation === 'a full cap'
                  ? { maxClaims: 1 }
                  : {}
      )
      if (situation === 'a full cap') {
        await perks.claimPromotion((await student()).id, promotion.id)
      }
      const user = await student(situation === 'not enough points' ? 25 : 60)
      const id = situation === 'a missing promotion' ? 999999 : promotion.id

      const result = await perks.claimPromotion(user.id, id)

      expect(result.result).toBe(expected)
      if (result.result === 'locked') expect(result.pointsNeeded).toBe(15)
      const rows = await database()
        .select()
        .from(claims)
        .where(eq(claims.userId, user.id))
      expect(rows).toHaveLength(0)
    })
  })

  it('needs the promotion level, not just the first one', async () => {
    await withTestDb(async () => {
      await createLevel({ rank: 1, minPoints: 40 })
      const level2 = await createLevel({ rank: 2, minPoints: 150 })
      const promotion = await createPromotion({ levelId: level2.id })
      const user = await student(100)

      expect(await perks.claimPromotion(user.id, promotion.id)).toEqual({
        result: 'locked',
        pointsNeeded: 50
      })
    })
  })

  it('keeps a revoked claim revoked', async () => {
    await withTestDb(async () => {
      const promotion = await createPromotion()
      const user = await student()
      await perks.claimPromotion(user.id, promotion.id)
      await database()
        .update(claims)
        .set({ revokedAt: new Date(), revokedReason: 'farming' })
        .where(eq(claims.userId, user.id))

      expect(await perks.claimPromotion(user.id, promotion.id)).toEqual({
        result: 'revoked'
      })
      expect(await perks.getStudentClaims(user.id)).toHaveLength(0)
    })
  })

  describe('under concurrency (a pool of 5 connections)', () => {
    /** Run claims at once on separate connections, as the API would. */
    async function concurrently<T>(runs: (() => Promise<T>)[]) {
      const client = postgres(process.env.DATABASE_URL_TEST!, { max: 5 })
      try {
        const db = drizzle(client, { schema })
        return await Promise.all(
          runs.map((run) => DatabaseContext.run(db, run))
        )
      } finally {
        await client.end()
      }
    }

    it('never goes over a cap of 1', async () => {
      const { promotion, users } = await withTestDb(async () => {
        const promotion = await createPromotion({ maxClaims: 1 })
        const users = []
        for (let i = 0; i < 5; i++) users.push(await student())
        return { promotion, users }
      })

      const results = await concurrently(
        users.map((u) => () => perks.claimPromotion(u.id, promotion.id))
      )

      expect(results.filter((r) => r.result === 'claimed')).toHaveLength(1)
      expect(results.filter((r) => r.result === 'sold_out')).toHaveLength(4)
      await withTestDb(async () => {
        const rows = await database()
          .select()
          .from(claims)
          .where(eq(claims.promotionId, promotion.id))
        expect(rows).toHaveLength(1)
      })
    })

    it('never gives one pool code to two students', async () => {
      const { promotion, users } = await withTestDb(async () => {
        const promotion = await createPromotion({ codeSource: 'partner_pool' })
        await addPoolCodes(promotion.id, ['EH-1', 'EH-2', 'EH-3'])
        const users = []
        for (let i = 0; i < 5; i++) users.push(await student())
        return { promotion, users }
      })

      const results = await concurrently(
        users.map((u) => () => perks.claimPromotion(u.id, promotion.id))
      )

      expect(results.filter((r) => r.result === 'claimed')).toHaveLength(3)
      await withTestDb(async () => {
        const given = await database()
          .select()
          .from(partnerCodes)
          .where(eq(partnerCodes.promotionId, promotion.id))
        const claimIds = given.map((row) => row.claimId)
        expect(claimIds.every((id) => id !== null)).toBe(true)
        expect(new Set(claimIds).size).toBe(3)
      })
    })

    it('gives one claim when a student presses twice at once', async () => {
      const { promotion, user } = await withTestDb(async () => ({
        promotion: await createPromotion(),
        user: await student()
      }))

      const results = await concurrently([
        () => perks.claimPromotion(user.id, promotion.id),
        () => perks.claimPromotion(user.id, promotion.id)
      ])

      expect(results.map((r) => r.result)).toEqual(['claimed', 'claimed'])
      await withTestDb(async () => {
        const rows = await database()
          .select()
          .from(claims)
          .where(eq(claims.userId, user.id))
        expect(rows).toHaveLength(1)
      })
    })
  })
})
