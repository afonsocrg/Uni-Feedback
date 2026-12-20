import { EmailService } from '@services'
import { database, perks } from '@uni-feedback/db'
import { claims, redemptions } from '@uni-feedback/db/schema'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createPartner,
  createPromotion,
  createRedeemer,
  createUser,
  givePoints
} from '../../../../test/helpers'
import { cleanAllTables, testEnv, withTestDb } from '../../../../test/setup'
import { app } from '../../router'
import { PERKS_RATE_LIMITS, resetValidationRateLimits } from '../rateLimit'

/** Telegram configured: its HTTP calls are stubbed in every test. */
const telegramEnv = {
  ...testEnv,
  TELEGRAM_BOT_TOKEN: 'test-token',
  TELEGRAM_CHAT_ID: '1'
}

/** Stub fetch; returns the texts sent to Telegram. */
function stubTelegram(fail = false) {
  const texts: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (!String(url).includes('api.telegram.org')) {
        throw new Error(`unexpected fetch ${url}`)
      }
      if (fail) throw new Error('Telegram down')
      texts.push(JSON.parse(String(init?.body)).text)
      return new Response('{}')
    })
  )
  return texts
}

const post = (step: 'check' | 'confirm', body: unknown, ip = '203.0.113.7') =>
  app.request(
    `/perks/validate/${step}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify(body)
    },
    telegramEnv
  )

/** A partner with a link, and a student's claimed code of ours. */
async function setup(
  usesPerStudent: number | null = 2,
  notifyEmail: string | null = null
) {
  const partner = await createPartner({ notifyEmail })
  const promotion = await createPromotion({
    partnerId: partner.id,
    usesPerStudent,
    title: '4 aulas grátis'
  })
  const { secret } = await createRedeemer(partner.id, 'Loja Saldanha')
  const user = await createUser({ email: 'aluna@example.com' })
  await givePoints(user.id, 60)
  const claimed = await perks.claimPromotion(user.id, promotion.id)
  if (claimed.result !== 'claimed' || !claimed.claim.code) {
    throw new Error('not claimed')
  }
  return { partner, secret, code: claimed.claim.code, claim: claimed.claim }
}

describe('perks validation API', () => {
  beforeEach(async () => {
    await cleanAllTables()
    resetValidationRateLimits()
  })
  beforeEach(() => {
    stubTelegram()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('checks without recording, then confirms uses until used up', async () => {
    await withTestDb(async () => {
      const { secret, code } = await setup(2)
      // As the partner types it: lower case, with the dash.
      const typed = `${code.slice(0, 3).toLowerCase()}-${code.slice(3)}`

      const check = await post('check', { secret, code: typed })
      expect(check.status).toBe(200)
      expect(await check.json()).toEqual({
        result: 'valid',
        title: '4 aulas grátis',
        useNumber: 1,
        usesPerStudent: 2,
        lastUse: null
      })

      const first = await (await post('confirm', { secret, code })).json()
      expect(first).toMatchObject({ result: 'valid', recorded: true })
      const second = await (await post('confirm', { secret, code })).json()
      expect(second).toMatchObject({
        result: 'valid',
        useNumber: 2,
        recorded: true,
        lastUse: { where: 'Loja Saldanha' }
      })
      const third = await (await post('confirm', { secret, code })).json()
      expect(third).toMatchObject({
        result: 'used_up',
        recorded: false,
        lastUse: { where: 'Loja Saldanha' }
      })
      for (const body of [first, second, third]) {
        const json = JSON.stringify(body)
        expect(json).not.toContain('redeemerId')
        expect(json).not.toContain('aluna@example.com')
        expect(json).not.toContain('userId')
      }
    })
  })

  it('answers a bad link, an unknown code and another partner exactly the same', async () => {
    await withTestDb(async () => {
      const { secret, code } = await setup()
      const other = await createPartner()
      const { secret: otherSecret } = await createRedeemer(other.id)

      const bodies = await Promise.all(
        [
          { secret: 'not-a-real-secret', code },
          { secret, code: 'ZZZZZZ' },
          { secret: otherSecret, code },
          { secret, code: '' }
        ].map(async (body) => {
          const res = await post('check', body)
          expect(res.status).toBe(200)
          return res.text()
        })
      )

      expect(new Set(bodies)).toEqual(new Set(['{"result":"invalid"}']))
    })
  })

  it('answers revoked for a revoked claim, and records nothing', async () => {
    await withTestDb(async () => {
      const { secret, code, claim } = await setup()
      await database()
        .update(claims)
        .set({ revokedAt: new Date() })
        .where(eq(claims.id, claim.id))

      const res = await post('confirm', { secret, code })

      expect(await res.json()).toEqual({ result: 'revoked', recorded: false })
    })
  })

  it('logs each failure with the redeemer, never the code', async () => {
    await withTestDb(async () => {
      const { secret } = await setup()
      const log = vi.spyOn(console, 'info').mockImplementation(() => {})

      await post('check', { secret, code: 'QWERTY' })
      await post('check', { secret: 'bad', code: 'QWERTY' })

      const lines = log.mock.calls.map((call) => String(call[0]))
      expect(lines).toHaveLength(2)
      expect(lines[0]).toMatch(
        /^\[perks\] check_failed redeemer=\d+ reason=invalid step=check$/
      )
      expect(lines[1]).toBe(
        '[perks] check_failed redeemer=none reason=invalid step=check'
      )
      expect(lines.join()).not.toContain('QWERTY')
    })
  })

  it('throttles one link, whatever the IP', async () => {
    await withTestDb(async () => {
      const { secret } = await setup()
      for (let i = 0; i < PERKS_RATE_LIMITS.perSecret; i++) {
        const res = await post(
          'check',
          { secret, code: 'AAAAAA' },
          `10.0.0.${i}`
        )
        expect(res.status).toBe(200)
      }

      const res = await post('check', { secret, code: 'AAAAAA' }, '10.0.1.1')

      expect(res.status).toBe(429)
      expect(await res.json()).toMatchObject({
        data: { reason: 'rate_limited' }
      })
    })
  })

  it('throttles one IP, whatever the link', async () => {
    await withTestDb(async () => {
      for (let i = 0; i < PERKS_RATE_LIMITS.perIp; i++) {
        const res = await post('check', { secret: `s${i}`, code: 'AAAAAA' })
        expect(res.status).toBe(200)
      }

      const res = await post('check', { secret: 'fresh', code: 'AAAAAA' })

      expect(res.status).toBe(429)
    })
  })

  it('rejects a malformed body', async () => {
    await withTestDb(async () => {
      expect((await post('check', { code: 'AAAAAA' })).status).toBe(400)
    })
  })

  describe('partner email (D34)', () => {
    it('sends one email per recorded use when the partner has notify_email', async () => {
      await withTestDb(async () => {
        const send = vi
          .spyOn(EmailService.prototype, 'sendPerkRedemptionEmail')
          .mockResolvedValue()
        const { secret, code } = await setup(1, 'loja@example.com')

        await post('check', { secret, code })
        await post('confirm', { secret, code })
        await post('confirm', { secret, code }) // used up: no email

        expect(send).toHaveBeenCalledTimes(1)
        expect(send.mock.calls[0][0]).toBe('loja@example.com')
        expect(send.mock.calls[0][1]).toMatchObject({
          notifyEmail: 'loja@example.com',
          promotionTitle: '4 aulas grátis',
          code,
          redeemerLabel: 'Loja Saldanha'
        })
      })
    })

    it('sends nothing without notify_email', async () => {
      await withTestDb(async () => {
        const send = vi.spyOn(EmailService.prototype, 'sendPerkRedemptionEmail')
        const { secret, code } = await setup(1, null)

        await post('confirm', { secret, code })

        expect(send).not.toHaveBeenCalled()
      })
    })

    it('keeps the use when the email fails, and logs it', async () => {
      await withTestDb(async () => {
        vi.spyOn(
          EmailService.prototype,
          'sendPerkRedemptionEmail'
        ).mockRejectedValue(new Error('Resend down'))
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
        const telegram = stubTelegram()
        const { secret, code, claim } = await setup(1, 'loja@example.com')

        const res = await post('confirm', { secret, code })

        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject({ recorded: true })
        const uses = await database()
          .select()
          .from(redemptions)
          .where(eq(redemptions.claimId, claim.id))
        expect(uses).toHaveLength(1)
        expect(String(errors.mock.calls[0][0])).toBe(
          `[perks] redemption_email failed redemption=${uses[0].id}`
        )
        expect(telegram).toHaveLength(2)
        expect(telegram[0]).toContain('PERK EMAIL FAILED')
        expect(telegram[0]).toContain('loja@example.com')
        expect(telegram[0]).toContain('Resend down')
        expect(telegram[1]).toContain('PERK REDEEMED')
      })
    })
  })

  describe('Telegram (Afonso)', () => {
    it('tells which promotion, partner, student and use', async () => {
      await withTestDb(async () => {
        const telegram = stubTelegram()
        const { secret, code } = await setup(2)

        await post('check', { secret, code }) // a check alone: nothing
        await post('confirm', { secret, code })

        expect(telegram).toHaveLength(1)
        expect(telegram[0]).toContain('PERK REDEEMED')
        expect(telegram[0]).toContain('4 aulas grátis')
        expect(telegram[0]).toContain('confirmed by Loja Saldanha')
        expect(telegram[0]).toContain('aluna@example.com')
        expect(telegram[0]).toContain('use 1 of 2')
        expect(telegram[0]).toContain('No partner email')
      })
    })

    it('keeps the use when Telegram is down', async () => {
      await withTestDb(async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        stubTelegram(true)
        const { secret, code } = await setup(1)

        const res = await post('confirm', { secret, code })

        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject({ recorded: true })
      })
    })
  })
})
