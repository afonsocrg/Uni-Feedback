import { database } from '@uni-feedback/db'
import {
  claims,
  partnerCodes,
  partnerLinks,
  promotions,
  type NewPromotion
} from '@uni-feedback/db/schema'
import fs from 'fs'
import path from 'path'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createLevel,
  createPartner,
  createPromotion,
  createUser
} from '../helpers'
import { cleanAllTables, getTestDb, withTestDb } from '../setup'

/**
 * Migration 0073 (perks): re-runnable, and its constraints reject the shapes
 * the data model rules out (perks checks C1, C4 where SQL can say it).
 */
describe('perks schema', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  /** Postgres error code of a rejected statement (23514 check, 23505 unique). */
  async function errorCode(run: () => Promise<unknown>) {
    try {
      await run()
    } catch (error) {
      const cause = (error as { cause?: { code?: string } }).cause
      return cause?.code ?? (error as { code?: string }).code
    }
    return 'no error'
  }

  it('replays the migration twice cleanly, keeping the data', async () => {
    await withTestDb(async () => {
      const promotion = await createPromotion()
      const migration = fs.readFileSync(
        path.resolve(
          __dirname,
          '../../../../packages/db/drizzle/0073_perks.sql'
        ),
        'utf-8'
      )
      await getTestDb().$client.unsafe(migration)
      await getTestDb().$client.unsafe(migration)

      const rows = await database().select().from(promotions)
      expect(rows.map((row) => row.id)).toEqual([promotion.id])
    })
  })

  it('partner links take one full https URL per known network', async () => {
    await withTestDb(async () => {
      const { id: partnerId } = await createPartner()
      const insert = (kind: string, url: string) => () =>
        database()
          .insert(partnerLinks)
          .values({ partnerId, kind: kind as 'instagram', url })
      const url = 'https://www.instagram.com/keep/'

      expect(await errorCode(insert('instagram', url))).toBe('no error')
      expect(await errorCode(insert('instagram', url))).toBe('23505')
      expect(await errorCode(insert('facebook', '@keep'))).toBe('23514')
      expect(await errorCode(insert('myspace', url))).toBe('23514')
    })
  })

  it('carries a single photo over to the list (0077), and replays', async () => {
    await withTestDb(async () => {
      const withPhoto = await createPromotion()
      const without = await createPromotion()
      const client = getTestDb().$client
      await client.unsafe(
        'ALTER TABLE perks.promotions ADD COLUMN image_url text'
      )
      await client`UPDATE perks.promotions SET image_url = 'a.jpg' WHERE id = ${withPhoto.id}`

      const migration = fs.readFileSync(
        path.resolve(
          __dirname,
          '../../../../packages/db/drizzle/0077_perks_promotion_images.sql'
        ),
        'utf-8'
      )
      await client.unsafe(migration)
      await client.unsafe(migration)

      const rows = await database().select().from(promotions)
      const photos = new Map(rows.map((row) => [row.id, row.imageUrls]))
      expect(photos.get(withPhoto.id)).toEqual(['a.jpg'])
      expect(photos.get(without.id)).toEqual([])
    })
  })

  describe('promotions reject bad rows', () => {
    async function insert(data: Partial<NewPromotion>) {
      const partner = await createPartner()
      const level = await createLevel()
      return database()
        .insert(promotions)
        .values({
          partnerId: partner.id,
          levelId: level.id,
          title: 't',
          badge: 'b',
          rules: 'r',
          howToRedeem: 'h',
          codeSource: 'ours',
          ...data
        })
    }

    it.each<[string, Partial<NewPromotion>]>([
      ['a cap of 0', { maxClaims: 0 }],
      ['seven photos', { imageUrls: Array(7).fill('a.jpg') }],
      ['0 uses per student', { usesPerStudent: 0 }],
      [
        'an end before the start',
        {
          startsAt: new Date('2027-02-01'),
          expiresAt: new Date('2027-01-01')
        }
      ],
      ['a shared code on our code', { sharedCode: 'UNIFEEDBACK15' }],
      [
        'a shared image on a partner pool',
        { codeSource: 'partner_pool', sharedImageKey: 'perks/abc' }
      ],
      ['partner_shared with nothing to share', { codeSource: 'partner_shared' }]
    ])('%s', async (_, data) => {
      await withTestDb(async () => {
        expect(await errorCode(() => insert(data))).toBe('23514')
      })
    })

    it('accepts partner_shared with a code, and no cap', async () => {
      await withTestDb(async () => {
        expect(
          await errorCode(() =>
            insert({
              codeSource: 'partner_shared',
              sharedCode: 'UNIFEEDBACK15',
              maxClaims: null,
              usesPerStudent: null
            })
          )
        ).toBe('no error')
      })
    })
  })

  it('rejects a level of rank 0, and two levels of one rank', async () => {
    await withTestDb(async () => {
      expect(await errorCode(() => createLevel({ rank: 0 }))).toBe('23514')
      await createLevel({ rank: 1 })
      expect(await errorCode(() => createLevel({ rank: 1 }))).toBe('23505')
    })
  })

  it('allows one claim per student per promotion, and unique codes', async () => {
    await withTestDb(async () => {
      const promotion = await createPromotion()
      const other = await createPromotion()
      const user = await createUser()
      await database()
        .insert(claims)
        .values({ promotionId: promotion.id, userId: user.id, code: 'ABC234' })

      expect(
        await errorCode(() =>
          database()
            .insert(claims)
            .values({ promotionId: promotion.id, userId: user.id })
        )
      ).toBe('23505')
      expect(
        await errorCode(() =>
          database()
            .insert(claims)
            .values({ promotionId: other.id, userId: user.id, code: 'ABC234' })
        )
      ).toBe('23505')
      expect(
        await errorCode(() =>
          database()
            .insert(claims)
            .values({ promotionId: other.id, userId: user.id, code: 'ABC23' })
        )
      ).toBe('23514')
    })
  })

  it('never gives one pool code twice, nor lists a code twice', async () => {
    await withTestDb(async () => {
      const promotion = await createPromotion({ codeSource: 'partner_pool' })
      const [alice, bob] = [await createUser(), await createUser()]
      const [claim] = await database()
        .insert(claims)
        .values({ promotionId: promotion.id, userId: alice.id })
        .returning()
      await database().insert(claims).values({
        promotionId: promotion.id,
        userId: bob.id
      })
      await database()
        .insert(partnerCodes)
        .values({ promotionId: promotion.id, code: 'EH-1', claimId: claim.id })

      expect(
        await errorCode(() =>
          database().insert(partnerCodes).values({
            promotionId: promotion.id,
            code: 'EH-2',
            claimId: claim.id
          })
        )
      ).toBe('23505')
      expect(
        await errorCode(() =>
          database()
            .insert(partnerCodes)
            .values({ promotionId: promotion.id, code: 'EH-1' })
        )
      ).toBe('23505')
    })
  })
})
