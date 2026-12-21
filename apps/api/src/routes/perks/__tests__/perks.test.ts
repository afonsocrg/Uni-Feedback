import { database } from '@uni-feedback/db'
import { claims } from '@uni-feedback/db/schema'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createAuthenticatedUser,
  createLevel,
  createPartner,
  createPromotion,
  givePoints
} from '../../../../test/helpers'
import { cleanAllTables, testEnv, withTestDb } from '../../../../test/setup'
import { app } from '../../router'

/** Fake credentials: presigning is local, nothing is fetched. */
const env = {
  ...testEnv,
  R2_ACCOUNT_ID: 'testaccount',
  R2_ACCESS_KEY_ID: 'test-key',
  R2_SECRET_ACCESS_KEY: 'test-secret',
  R2_BUCKET_NAME: 'uni-feedback-private'
}

const claim = (promotionId: string, cookie?: string) =>
  app.request(
    `/perks/promotions/${promotionId}/claim`,
    { method: 'POST', headers: cookie ? { Cookie: cookie } : {} },
    env
  )

const image = (claimId: number, cookie?: string) =>
  app.request(
    `/perks/claims/${claimId}/image`,
    { headers: cookie ? { Cookie: cookie } : {} },
    env
  )

/** A logged-in student with these perk points. */
async function student(points = 60) {
  const auth = await createAuthenticatedUser()
  if (points > 0) await givePoints(auth.user.id, points)
  return auth
}

describe('perks routes', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  describe('POST /perks/promotions/:id/claim', () => {
    it('needs a logged-in student', async () => {
      await withTestDb(async () => {
        const promotion = await createPromotion()
        expect((await claim(promotion.publicId)).status).toBe(401)
      })
    })

    it('answers the code card, and the same card on a second press (D73)', async () => {
      await withTestDb(async () => {
        const partner = await createPartner({
          slug: 'keep',
          notifyEmail: 'loja@example.com',
          leadId: 'B123'
        })
        const promotion = await createPromotion({
          partnerId: partner.id,
          actionUrl: 'https://example.com/reservar?c={code}',
          usesPerStudent: 4
        })
        const { cookie } = await student()

        const first = await claim(promotion.publicId, cookie)
        const second = await claim(promotion.publicId, cookie)

        expect(first.status).toBe(200)
        expect(second.status).toBe(200)
        const a = await first.json()
        const b = await second.json()
        expect(a.isNew).toBe(true)
        expect(b.isNew).toBe(false)
        expect(b.card).toEqual(a.card)
        expect(a.card).toMatchObject({
          promotion: {
            id: promotion.publicId,
            title: promotion.title,
            howToRedeem: promotion.howToRedeem,
            lifecycle: 'active'
          },
          partner: { slug: 'keep', name: partner.name },
          hasImage: false,
          redemptionCount: 0,
          usesLeft: 4
        })
        expect(a.card.code).toMatch(/^[2-9A-HJ-NP-Z]{6}$/)
        expect(a.card.actionUrl).toBe(
          `https://example.com/reservar?c=${a.card.code}`
        )
        const body = JSON.stringify(a)
        for (const hidden of ['loja@example.com', 'B123', 'notifyEmail']) {
          expect(body).not.toContain(hidden)
        }
      })
    })

    it('gives the shared code, never the image key', async () => {
      await withTestDb(async () => {
        const promotion = await createPromotion({
          codeSource: 'partner_shared',
          sharedCode: 'UNIFEEDBACK15',
          sharedImageKey: 'a1b2c3/voucher.png'
        })
        const { cookie } = await student()

        const res = await claim(promotion.publicId, cookie)
        const { card } = await res.json()

        expect(card.code).toBe('UNIFEEDBACK15')
        expect(card.hasImage).toBe(true)
        expect(JSON.stringify(card)).not.toContain('a1b2c3')
      })
    })

    it('refuses with a reason the page can show', async () => {
      await withTestDb(async () => {
        const levelTwo = await createLevel({ rank: 2, minPoints: 150 })
        const locked = await createPromotion({ levelId: levelTwo.id })
        const ended = await createPromotion({
          expiresAt: new Date(Date.now() - 60_000)
        })
        const draft = await createPromotion({ status: 'draft' })
        const full = await createPromotion({ maxClaims: 1 })
        const [rich, other] = [await student(60), await student(60)]
        await claim(full.publicId, other.cookie)

        const answer = async (res: Response) => ({
          status: res.status,
          body: await res.json()
        })

        expect(
          await answer(await claim(locked.publicId, rich.cookie))
        ).toMatchObject({
          status: 403,
          body: { data: { reason: 'locked', pointsNeeded: 90 } }
        })
        expect(
          await answer(await claim(ended.publicId, rich.cookie))
        ).toMatchObject({
          status: 409,
          body: { data: { reason: 'ended' } }
        })
        expect(
          await answer(await claim(draft.publicId, rich.cookie))
        ).toMatchObject({
          status: 409,
          body: { data: { reason: 'unavailable' } }
        })
        expect(
          await answer(await claim(full.publicId, rich.cookie))
        ).toMatchObject({
          status: 409,
          body: { data: { reason: 'sold_out' } }
        })
        expect((await claim('nao-existe', rich.cookie)).status).toBe(404)
      })
    })

    it('refuses a student whose claim was revoked', async () => {
      await withTestDb(async () => {
        const promotion = await createPromotion()
        const { user, cookie } = await student()
        await claim(promotion.publicId, cookie)
        await database()
          .update(claims)
          .set({ revokedAt: new Date(), revokedReason: 'farming' })
          .where(eq(claims.userId, user.id))

        const res = await claim(promotion.publicId, cookie)

        expect(res.status).toBe(403)
        expect(await res.json()).toMatchObject({ data: { reason: 'revoked' } })
      })
    })
  })

  describe('GET /perks/claims/:id/image', () => {
    async function claimedImage() {
      const promotion = await createPromotion({
        codeSource: 'partner_shared',
        sharedImageKey: 'a1b2c3/voucher.png'
      })
      const owner = await student()
      const res = await claim(promotion.publicId, owner.cookie)
      const { card } = await res.json()
      return { owner, claimId: card.claimId as number }
    }

    it('redirects the student who claimed it to a short-lived private URL', async () => {
      await withTestDb(async () => {
        const { owner, claimId } = await claimedImage()

        const res = await image(claimId, owner.cookie)

        expect(res.status).toBe(302)
        const location = new URL(res.headers.get('Location') ?? '')
        expect(location.host).toBe(
          'uni-feedback-private.testaccount.r2.cloudflarestorage.com'
        )
        expect(location.pathname).toBe('/perks/a1b2c3/voucher.png')
        expect(location.searchParams.get('X-Amz-Expires')).toBe('300')
        expect(res.headers.get('Cache-Control')).toBe('private, no-store')
      })
    })

    it('is 404 for anyone else, a revoked claim or no image', async () => {
      await withTestDb(async () => {
        const { owner, claimId } = await claimedImage()
        const stranger = await student()
        const plain = await createPromotion()
        const { card } = await (
          await claim(plain.publicId, owner.cookie)
        ).json()

        expect((await image(claimId)).status).toBe(401)
        expect((await image(claimId, stranger.cookie)).status).toBe(404)
        expect((await image(card.claimId, owner.cookie)).status).toBe(404)

        await database()
          .update(claims)
          .set({ revokedAt: new Date() })
          .where(eq(claims.id, claimId))
        expect((await image(claimId, owner.cookie)).status).toBe(404)
      })
    })
  })

  describe('GET /perks/claims', () => {
    const list = (cookie?: string) =>
      app.request(
        '/perks/claims',
        { headers: cookie ? { Cookie: cookie } : {} },
        env
      )

    it('needs a logged-in student', async () => {
      await withTestDb(async () => {
        expect((await list()).status).toBe(401)
      })
    })

    it("lists the student's own codes, never another's nor a revoked one", async () => {
      await withTestDb(async () => {
        const [kept, revoked] = [
          await createPromotion(),
          await createPromotion()
        ]
        const [a, b] = [await student(), await student()]
        await claim(kept.publicId, a.cookie)
        await claim(revoked.publicId, a.cookie)
        await database()
          .update(claims)
          .set({ revokedAt: new Date() })
          .where(eq(claims.promotionId, revoked.id))

        const mine = await (await list(a.cookie)).json()
        expect(
          mine.claims.map((c: { promotion: { id: string } }) => c.promotion.id)
        ).toEqual([kept.publicId])
        expect(await (await list(b.cookie)).json()).toEqual({ claims: [] })
      })
    })
  })

  describe('Telegram on a new claim', () => {
    function stubTelegram(fail = false) {
      const texts: string[] = []
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init?: RequestInit) => {
          if (fail) throw new Error('Telegram down')
          texts.push(JSON.parse(String(init?.body)).text)
          return new Response('{}')
        })
      )
      return texts
    }
    const telegramEnv = {
      ...env,
      TELEGRAM_BOT_TOKEN: 'test-token',
      TELEGRAM_CHAT_ID: '1'
    }
    const claimWithTelegram = (promotionId: string, cookie: string) =>
      app.request(
        `/perks/promotions/${promotionId}/claim`,
        { method: 'POST', headers: { Cookie: cookie } },
        telegramEnv
      )

    afterEach(() => {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    })

    it('tells the promotion, partner, student and the cap, once', async () => {
      await withTestDb(async () => {
        const telegram = stubTelegram()
        const partner = await createPartner({ slug: 'keep', name: 'KEEP' })
        const promotion = await createPromotion({
          partnerId: partner.id,
          maxClaims: 30
        })
        const { user, cookie } = await student(60)

        await claimWithTelegram(promotion.publicId, cookie)
        await claimWithTelegram(promotion.publicId, cookie) // "Ver código": no message

        expect(telegram).toHaveLength(1)
        expect(telegram[0]).toContain('PERK CLAIMED')
        expect(telegram[0]).toContain('KEEP (keep)')
        expect(telegram[0]).toContain(promotion.title)
        expect(telegram[0]).toContain(`Student ${user.id}: ${user.email}`)
        expect(telegram[0]).toContain('60 perk points')
        expect(telegram[0]).toContain('1 of 30 claims')
      })
    })

    it('still claims when Telegram is down', async () => {
      await withTestDb(async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        stubTelegram(true)
        const promotion = await createPromotion()
        const { cookie } = await student(60)

        const res = await claimWithTelegram(promotion.publicId, cookie)

        expect(res.status).toBe(200)
        expect((await res.json()).isNew).toBe(true)
      })
    })
  })
})
