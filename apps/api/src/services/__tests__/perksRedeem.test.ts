import { DatabaseContext, database, perks } from '@uni-feedback/db'
import * as schema from '@uni-feedback/db/schema'
import {
  claims,
  promotions,
  redeemers,
  redemptions
} from '@uni-feedback/db/schema'
import { formatPerkCode } from '@uni-feedback/utils'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createPartner,
  createPromotion,
  createRedeemer,
  createUser,
  givePoints
} from '../../../test/helpers'
import { cleanAllTables, withTestDb } from '../../../test/setup'

/** Checking and confirming a code at the partner (perks D35, D38, D68). */
describe('perks redeem', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  /** A partner, its link, a promotion of ours and a student's claim. */
  async function setup(promotionData = {}) {
    const partner = await createPartner()
    const { redeemer, secret } = await createRedeemer(
      partner.id,
      'Campo Grande'
    )
    const promotion = await createPromotion({
      partnerId: partner.id,
      title: '5% no traje completo',
      ...promotionData
    })
    const user = await createUser()
    await givePoints(user.id, 60)
    const result = await perks.claimPromotion(user.id, promotion.id)
    if (result.result !== 'claimed') throw new Error(result.result)
    return { partner, redeemer, secret, promotion, code: result.claim.code! }
  }

  it('checks without recording, then confirms once', async () => {
    await withTestDb(async () => {
      const { secret, code, redeemer } = await setup()

      const check = await perks.checkCode(
        secret,
        formatPerkCode(code).toLowerCase()
      )
      expect(check).toEqual({
        result: 'valid',
        title: '5% no traje completo',
        useNumber: 1,
        usesPerStudent: 1,
        lastUse: null,
        redeemerId: redeemer.id
      })
      expect(await database().select().from(redemptions)).toHaveLength(0)

      const at = new Date('2027-02-10T14:32:00Z')
      const confirmed = await perks.confirmRedemption(secret, code, at)
      expect(confirmed.result).toBe('valid')
      expect(confirmed.recorded).toBe(true)

      const again = await perks.checkCode(secret, code)
      expect(again).toMatchObject({
        result: 'used_up',
        lastUse: { at, where: 'Campo Grande' }
      })
    })
  })

  it('answers a bad secret, a revoked link, an unknown code and another partner exactly alike', async () => {
    await withTestDb(async () => {
      const { secret, code, redeemer } = await setup()
      const other = await createPartner()
      const { secret: otherSecret } = await createRedeemer(other.id)

      const answers = [
        await perks.checkCode('not-a-secret', code),
        await perks.checkCode('', code),
        await perks.checkCode(secret, 'ZZZZZZ'),
        await perks.checkCode(secret, 'nonsense'),
        await perks.checkCode(otherSecret, code)
      ]
      await database()
        .update(redeemers)
        .set({ revokedAt: new Date() })
        .where(eq(redeemers.id, redeemer.id))
      answers.push(await perks.checkCode(secret, code))

      for (const answer of answers) {
        expect({ result: answer.result }).toEqual({ result: 'invalid' })
      }
      // The body a client sees (without the internal redeemerId) is identical.
      const bodies = answers.map(({ redeemerId: _, ...body }) => body)
      expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1)
    })
  })

  it('answers a revoked claim', async () => {
    await withTestDb(async () => {
      const { secret, code } = await setup()
      await database().update(claims).set({ revokedAt: new Date() })

      expect((await perks.confirmRedemption(secret, code)).result).toBe(
        'revoked'
      )
    })
  })

  it('still redeems while paused, not once ended', async () => {
    await withTestDb(async () => {
      const { secret, code, promotion } = await setup()
      await database()
        .update(promotions)
        .set({ status: 'paused' })
        .where(eq(promotions.id, promotion.id))
      expect((await perks.checkCode(secret, code)).result).toBe('valid')

      await database()
        .update(promotions)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(promotions.id, promotion.id))
      const ended = await perks.confirmRedemption(secret, code)
      expect(ended.result).toBe('ended')
      expect(ended.recorded).toBe(false)
    })
  })

  it('counts uses as the promotion says now (D68)', async () => {
    await withTestDb(async () => {
      const { secret, code, promotion } = await setup()
      await perks.confirmRedemption(secret, code)
      expect((await perks.checkCode(secret, code)).result).toBe('used_up')

      await database()
        .update(promotions)
        .set({ usesPerStudent: 4 })
        .where(eq(promotions.id, promotion.id))

      expect(await perks.checkCode(secret, code)).toMatchObject({
        result: 'valid',
        useNumber: 2,
        usesPerStudent: 4
      })
    })
  })

  it('records one use when two confirms of a single-use code race', async () => {
    const { secret, code } = await withTestDb(() => setup())
    const client = postgres(process.env.DATABASE_URL_TEST!, { max: 2 })
    try {
      const db = drizzle(client, { schema })
      const results = await Promise.all(
        [1, 2].map(() =>
          DatabaseContext.run(db, () => perks.confirmRedemption(secret, code))
        )
      )
      expect(results.map((r) => r.result).sort()).toEqual(['used_up', 'valid'])
      expect(results.filter((r) => r.recorded)).toHaveLength(1)
    } finally {
      await client.end()
    }
    await withTestDb(async () => {
      expect(await database().select().from(redemptions)).toHaveLength(1)
    })
  })

  it('makes 128-bit secrets stored only as a hash', () => {
    const secret = perks.createRedeemerSecret()
    expect(secret).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(perks.hashRedeemerSecret(secret)).toMatch(/^[0-9a-f]{64}$/)
    expect(perks.hashRedeemerSecret(secret)).not.toContain(secret)
  })
})
