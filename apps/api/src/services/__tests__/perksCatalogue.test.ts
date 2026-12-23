import { database, perks } from '@uni-feedback/db'
import {
  categories,
  claims,
  partnerCodes,
  partnerLinks,
  partnerLocations,
  promotions,
  promotionsCategories,
  promotionsPartnerLocations,
  redemptions
} from '@uni-feedback/db/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createLevel,
  createPartner,
  createPromotion,
  createRedeemer,
  createUser,
  givePoints
} from '../../../test/helpers'
import { cleanAllTables, withTestDb } from '../../../test/setup'

const NOW = new Date('2027-02-10T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000

/** Fields that must never reach a page (step 9). */
const HIDDEN = [
  'sharedCode',
  'sharedImageKey',
  'notifyEmail',
  'leadId',
  'codeSource',
  'status',
  'maxClaims'
]

function hiddenFieldsIn(value: unknown): string[] {
  const json = JSON.stringify(value)
  return HIDDEN.filter((field) => json.includes(`"${field}"`))
}

async function addLocation(partnerId: number, name: string) {
  const [location] = await database()
    .insert(partnerLocations)
    .values({
      partnerId,
      name,
      address: `${name}, Lisboa`,
      latitude: 38.7,
      longitude: -9.1
    })
    .returning()
  return location
}

/** A student whose points were logged a week before NOW. */
async function student(points: number) {
  const user = await createUser()
  if (points > 0) {
    await givePoints(user.id, points, new Date(NOW.getTime() - 7 * DAY))
  }
  return user
}

describe('perks catalogue', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  describe('listPromotions', () => {
    it('lists only active promotions in their dates', async () => {
      await withTestDb(async () => {
        const listed = await createPromotion({ title: 'Ativa' })
        await createPromotion({ title: 'Rascunho', status: 'draft' })
        await createPromotion({ title: 'Pausada', status: 'paused' })
        await createPromotion({
          title: 'Ainda não começou',
          startsAt: new Date(NOW.getTime() + DAY)
        })
        await createPromotion({
          title: 'Acabou',
          expiresAt: new Date(NOW.getTime() - DAY)
        })

        const { promotions } = await perks.listPromotions(NOW)

        expect(promotions.map((card) => card.id)).toEqual([listed.publicId])
      })
    })

    it('counts claims left against the cap and a partner pool', async () => {
      await withTestDb(async () => {
        const capped = await createPromotion({ maxClaims: 3 })
        const uncapped = await createPromotion()
        const pool = await createPromotion({
          codeSource: 'partner_pool',
          maxClaims: 10
        })
        const full = await createPromotion({ maxClaims: 1 })
        await database()
          .insert(partnerCodes)
          .values([
            { promotionId: pool.id, code: 'P-1' },
            { promotionId: pool.id, code: 'P-2' }
          ])
        const [a, b] = [await student(60), await student(60)]
        await perks.claimPromotion(a.id, capped.id, NOW)
        await perks.claimPromotion(a.id, pool.id, NOW)
        await perks.claimPromotion(b.id, full.id, NOW)

        const { promotions } = await perks.listPromotions(NOW)
        const card = (id: string) => promotions.find((c) => c.id === id)

        expect(card(capped.publicId)).toMatchObject({
          remaining: 2,
          soldOut: false
        })
        expect(card(uncapped.publicId)).toMatchObject({
          remaining: null,
          soldOut: false
        })
        // 9 under the cap, but only 1 code left.
        expect(card(pool.publicId)).toMatchObject({
          remaining: 1,
          soldOut: false
        })
        expect(card(full.publicId)).toMatchObject({
          remaining: 0,
          soldOut: true
        })
        // Sold out stays listed, last.
        expect(promotions.at(-1)?.id).toBe(full.publicId)
      })
    })

    it('gives locations, categories, filters and thresholds, never hidden fields', async () => {
      await withTestDb(async () => {
        const partner = await createPartner({
          notifyEmail: 'loja@example.com',
          leadId: 'B999'
        })
        const [parque, baixa] = [
          await addLocation(partner.id, 'Parque'),
          await addLocation(partner.id, 'Baixa')
        ]
        const everywhere = await createPromotion({ partnerId: partner.id })
        const onlyBaixa = await createPromotion({
          partnerId: partner.id,
          isAtAllLocations: false
        })
        await database()
          .insert(promotionsPartnerLocations)
          .values({ promotionId: onlyBaixa.id, locationId: baixa.id })
        const shared = await createPromotion({
          codeSource: 'partner_shared',
          sharedCode: 'SEGREDO15',
          sharedImageKey: 'perks/segredo.png'
        })
        const [desporto] = await database()
          .insert(categories)
          .values([
            {
              slug: 'desporto',
              namePt: 'Desporto',
              nameEn: 'Sports',
              icon: 'dumbbell',
              sortOrder: 1
            },
            {
              slug: 'cinema',
              namePt: 'Cinema',
              nameEn: 'Cinema',
              icon: 'clapperboard',
              sortOrder: 2
            }
          ])
          .returning()
        await database()
          .insert(promotionsCategories)
          .values({ promotionId: everywhere.id, categoryId: desporto.id })
        await createLevel({ rank: 2, minPoints: 150 })

        const list = await perks.listPromotions(NOW)
        const card = (id: string) => list.promotions.find((c) => c.id === id)

        expect(card(everywhere.publicId)?.locations.map((l) => l.id)).toEqual([
          parque.id,
          baixa.id
        ])
        expect(card(onlyBaixa.publicId)?.locations.map((l) => l.id)).toEqual([
          baixa.id
        ])
        expect(card(everywhere.publicId)?.categories).toEqual(['desporto'])
        expect(card(shared.publicId)?.categories).toEqual([])
        expect(list.categories.map((c) => c.slug)).toEqual([
          'desporto',
          'cinema'
        ])
        expect(list.levels).toEqual([
          { rank: 1, minPoints: 40 },
          { rank: 2, minPoints: 150 }
        ])
        expect(hiddenFieldsIn(list)).toEqual([])
        expect(JSON.stringify(list)).not.toContain('SEGREDO15')
        expect(JSON.stringify(list)).not.toContain('loja@example.com')
      })
    })
  })

  describe('getListedPartner', () => {
    it('returns a partner with a listed promotion, without hidden fields', async () => {
      await withTestDb(async () => {
        const partner = await createPartner({ slug: 'escape-hunt' })
        await createPromotion({ partnerId: partner.id })

        const found = await perks.getListedPartner('escape-hunt', NOW)

        expect(found?.slug).toBe('escape-hunt')
        expect(hiddenFieldsIn(found)).toEqual([])
      })
    })

    it('is null for an unknown slug and for a partner with nothing listed (D74)', async () => {
      await withTestDb(async () => {
        const partner = await createPartner({ slug: 'limitless' })
        await createPromotion({ partnerId: partner.id, status: 'draft' })

        expect(await perks.getListedPartner('nao-existe', NOW)).toBeNull()
        expect(await perks.getListedPartner('limitless', NOW)).toBeNull()
      })
    })
  })

  describe('getPromotionPage', () => {
    async function setup(data?: Parameters<typeof createPromotion>[0]) {
      const partner = await createPartner({ slug: 'keep' })
      const promotion = await createPromotion({
        partnerId: partner.id,
        ...data
      })
      return { partner, promotion }
    }

    it("gives the partner's own profiles, in the order the icons show", async () => {
      await withTestDb(async () => {
        const { partner, promotion } = await setup()
        const other = await createPartner()
        await database()
          .insert(partnerLinks)
          .values([
            {
              partnerId: partner.id,
              kind: 'linkedin',
              url: 'https://www.linkedin.com/company/keep/'
            },
            {
              partnerId: partner.id,
              kind: 'instagram',
              url: 'https://www.instagram.com/keep/'
            },
            {
              partnerId: other.id,
              kind: 'facebook',
              url: 'https://www.facebook.com/other/'
            }
          ])

        const page = await perks.getPromotionPage(
          'keep',
          promotion.publicId,
          NOW
        )

        expect(page?.promotion.partnerLinks).toEqual([
          { kind: 'instagram', url: 'https://www.instagram.com/keep/' },
          { kind: 'linkedin', url: 'https://www.linkedin.com/company/keep/' }
        ])
      })
    })

    it('gives the English copy next to the Portuguese, null when missing', async () => {
      await withTestDb(async () => {
        const { promotion } = await setup({
          titleEn: '1 litre of beer for 3 €',
          rulesEn: '- Once per student.'
        })

        const page = await perks.getPromotionPage(
          'keep',
          promotion.publicId,
          NOW
        )
        const { promotions } = await perks.listPromotions(NOW)

        expect(page?.promotion).toMatchObject({
          titleEn: '1 litre of beer for 3 €',
          badgeEn: null,
          rulesEn: '- Once per student.',
          howToRedeemEn: null
        })
        expect(promotions[0].titleEn).toBe('1 litre of beer for 3 €')
      })
    })

    it('gives the photos in order, and none to the list', async () => {
      await withTestDb(async () => {
        const imageUrls = ['b.jpg', 'a.jpg', 'c.jpg']
        const { promotion } = await setup({ imageUrls })

        const page = await perks.getPromotionPage(
          'keep',
          promotion.publicId,
          NOW
        )
        const { promotions } = await perks.listPromotions(NOW)

        expect(page?.promotion.imageUrls).toEqual(imageUrls)
        expect(promotions[0]).not.toHaveProperty('imageUrls')
      })
    })

    it('shows a listed promotion to anyone, with its rules', async () => {
      await withTestDb(async () => {
        const { promotion } = await setup()

        const page = await perks.getPromotionPage(
          'keep',
          promotion.publicId,
          NOW
        )

        expect(page?.promotion.rules).toBe(promotion.rules)
        expect(page?.promotion.howToRedeem).toBe(promotion.howToRedeem)
        expect(page?.decision).toEqual({ result: 'login_required' })
        expect(page?.student).toBeNull()
        expect(hiddenFieldsIn(page)).toEqual([])
      })
    })

    it('is null for another partner, a draft or an ended promotion', async () => {
      await withTestDb(async () => {
        const { promotion } = await setup()
        const draft = await createPromotion({
          partnerId: promotion.partnerId,
          status: 'draft'
        })
        const ended = await createPromotion({
          partnerId: promotion.partnerId,
          expiresAt: new Date(NOW.getTime() - DAY)
        })

        expect(
          await perks.getPromotionPage('outro', promotion.publicId, NOW)
        ).toBeNull()
        expect(
          await perks.getPromotionPage('keep', draft.publicId, NOW)
        ).toBeNull()
        expect(
          await perks.getPromotionPage('keep', ended.publicId, NOW)
        ).toBeNull()
        expect(
          await perks.getPromotionPage('keep', 'nao-existe', NOW)
        ).toBeNull()
      })
    })

    it("gives the student's points and the button for each state", async () => {
      await withTestDb(async () => {
        const { promotion } = await setup()
        const levelTwo = await createLevel({ rank: 2, minPoints: 150 })
        const level2 = await createPromotion({
          partnerId: promotion.partnerId,
          levelId: levelTwo.id
        })
        const soldOut = await createPromotion({
          partnerId: promotion.partnerId,
          maxClaims: 1
        })
        const [rich, poor, other] = [
          await student(60),
          await student(10),
          await student(60)
        ]
        await perks.claimPromotion(other.id, soldOut.id, NOW)

        const page = (id: string, userId: number) =>
          perks.getPromotionPage('keep', id, NOW, userId)

        expect((await page(promotion.publicId, rich.id))?.decision).toEqual({
          result: 'can_claim'
        })
        expect(
          (await page(promotion.publicId, rich.id))?.student
        ).toMatchObject({
          points: 60,
          claim: null
        })
        expect((await page(promotion.publicId, poor.id))?.decision).toEqual({
          result: 'locked',
          pointsNeeded: 30
        })
        expect((await page(level2.publicId, rich.id))?.decision).toEqual({
          result: 'locked',
          pointsNeeded: 90
        })
        expect((await page(soldOut.publicId, rich.id))?.decision).toEqual({
          result: 'sold_out'
        })
        // The student who got the last one still sees their code button.
        expect((await page(soldOut.publicId, other.id))?.decision).toEqual({
          result: 'claimed'
        })
      })
    })

    it('shows a claim with its uses left, even after the promotion ends', async () => {
      await withTestDb(async () => {
        const { partner, promotion } = await setup({
          usesPerStudent: 4,
          expiresAt: new Date(NOW.getTime() + DAY)
        })
        const user = await student(60)
        const claimed = await perks.claimPromotion(user.id, promotion.id, NOW)
        if (claimed.result !== 'claimed') throw new Error('not claimed')
        const { redeemer } = await createRedeemer(partner.id)
        await database()
          .insert(redemptions)
          .values({ claimId: claimed.claim.id, redeemerId: redeemer.id })

        const later = new Date(NOW.getTime() + 2 * DAY)
        const page = await perks.getPromotionPage(
          'keep',
          promotion.publicId,
          later,
          user.id
        )

        expect(page?.promotion.lifecycle).toBe('ended')
        expect(page?.decision).toEqual({ result: 'claimed' })
        expect(page?.student?.claim).toMatchObject({
          id: claimed.claim.id,
          revoked: false,
          redemptionCount: 1,
          usesLeft: 3
        })
        // Nobody else reaches it once it ended.
        expect(
          await perks.getPromotionPage('keep', promotion.publicId, later)
        ).toBeNull()
        expect(JSON.stringify(page)).not.toContain(claimed.claim.code ?? '-')
      })
    })

    it('marks a revoked claim, and hides the promotion from that student once unlisted', async () => {
      await withTestDb(async () => {
        const { promotion } = await setup()
        const user = await student(60)
        const claimed = await perks.claimPromotion(user.id, promotion.id, NOW)
        if (claimed.result !== 'claimed') throw new Error('not claimed')
        await database()
          .update(claims)
          .set({ revokedAt: NOW, revokedReason: 'farming' })
          .where(eq(claims.id, claimed.claim.id))

        const listed = await perks.getPromotionPage(
          'keep',
          promotion.publicId,
          NOW,
          user.id
        )
        expect(listed?.student?.claim?.revoked).toBe(true)

        await database()
          .update(promotions)
          .set({ status: 'paused' })
          .where(eq(promotions.id, promotion.id))
        expect(
          await perks.getPromotionPage('keep', promotion.publicId, NOW, user.id)
        ).toBeNull()
      })
    })
  })
})
