import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { app } from '../../src/routes/router'
import { createUser } from '../helpers'
import { cleanAllTables, testEnv, withTestDb } from '../setup'

/**
 * Resend answers a rejected email with an error object, it never throws. These
 * go through the real SDK, with only the network faked.
 */
const env = {
  ...testEnv,
  NODE_ENV: 'development',
  RESEND_API_KEY: 're_test',
  TELEGRAM_BOT_TOKEN: 'bot',
  TELEGRAM_CHAT_ID: '1'
} as typeof testEnv

const EMAIL = 'ana_silva@example.com'
let resendDown: boolean
let telegram: Array<{ text: string; parse_mode?: string }>
let logs: string[]

const requestOtp = () =>
  app.request(
    '/auth/otp/request',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: EMAIL })
    },
    env
  )

beforeEach(async () => {
  await cleanAllTables()
  resendDown = true
  telegram = []
  logs = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (String(url).includes('api.telegram.org')) {
      telegram.push(JSON.parse(String(init.body)))
      return Response.json({ ok: true })
    }
    return resendDown
      ? Response.json(
          { name: 'rate_limit_exceeded', message: 'Too many requests' },
          { status: 429 }
        )
      : Response.json({ id: 'email-id' })
  })
  for (const method of ['log', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      logs.push(args.map(String).join(' '))
    })
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('A rejected email is a failure', () => {
  test('login code: 500, reported, and the student can retry at once', () =>
    withTestDb(async () => {
      const failed = await requestOtp()
      expect(failed.status).toBe(500)
      expect(logs.join('\n')).toContain('rate_limit_exceeded')
      expect(logs.join('\n')).not.toContain('sent successfully')
      expect(logs.join('\n')).not.toContain(EMAIL)
      expect(telegram).toHaveLength(1)
      expect(telegram[0].text).toContain('FAILED')
      expect(telegram[0].parse_mode).toBeUndefined()

      resendDown = false
      expect((await requestOtp()).status).toBe(200)
      expect(telegram).toHaveLength(1)

      // The cooldown still applies after a code that did go out
      expect((await requestOtp()).status).toBe(429)
    }))

  test('password reset: reported, but the response does not reveal the account', () =>
    withTestDb(async () => {
      await createUser({ email: EMAIL })
      const res = await app.request(
        '/auth/forgot-password',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: EMAIL })
        },
        env
      )
      expect(res.status).toBe(200)
      expect(telegram).toHaveLength(1)
    }))
})
