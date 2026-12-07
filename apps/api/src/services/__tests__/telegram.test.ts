import { afterEach, describe, expect, it, vi } from 'vitest'
import { sendNewSignupNotification } from '../telegram'

const env = {
  TELEGRAM_BOT_TOKEN: 'test-token',
  TELEGRAM_CHAT_ID: '123'
} as Env

describe('Telegram notifications', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('never throws when the request fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('fetch failed'))
    )

    await expect(
      sendNewSignupNotification(env, 'student@example.com')
    ).resolves.toBeNull()
    expect(console.error).toHaveBeenCalled()
  })

  it('logs a rejected message and still resolves', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{"ok":false}', { status: 400 }))
    )

    const response = await sendNewSignupNotification(env, 'student@example.com')
    expect(response?.status).toBe(400)
    expect(console.error).toHaveBeenCalled()
  })
})
