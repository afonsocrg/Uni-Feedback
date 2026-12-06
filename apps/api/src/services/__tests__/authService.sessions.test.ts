import { TOKEN_EXPIRATION_MS } from '@config/auth'
import { database } from '@uni-feedback/db'
import { sessions } from '@uni-feedback/db/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../../../test/helpers'
import { cleanAllTables, withTestDb } from '../../../test/setup'
import { AuthService } from '../authService'

const DAY = 24 * 60 * 60 * 1000

describe('AuthService sessions', () => {
  let authService: AuthService

  beforeEach(async () => {
    await cleanAllTables()
    authService = new AuthService({} as Env)
  })

  it('gives the session its role lifetime and the access token 15 minutes', () =>
    withTestDb(async () => {
      const student = await createUser({ role: 'student' })
      const admin = await createUser({ role: 'admin' })

      const s = await authService.createSession(student.id, 'student')
      const a = await authService.createSession(admin.id, 'admin')

      expect(s.expiresAt.getTime() - Date.now()).toBeGreaterThan(59 * DAY)
      expect(a.expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * DAY)
      expect(a.expiresAt.getTime() - Date.now()).toBeLessThan(31 * DAY)
      expect(s.accessExpiresAt.getTime() - Date.now()).toBeLessThanOrEqual(
        TOKEN_EXPIRATION_MS.ACCESS_TOKEN
      )
    }))

  it('keeps the session lifetime after a refresh (it used to drop to 15 minutes)', () =>
    withTestDb(async () => {
      const user = await createUser({ role: 'student' })
      const created = await authService.createSession(user.id, 'student')

      const result = await authService.refreshSession(created.refreshToken)

      expect(result?.kind).toBe('rotated')
      if (result?.kind !== 'rotated') return
      expect(result.session.expiresAt.getTime() - Date.now()).toBeGreaterThan(
        59 * DAY
      )
      expect(
        await authService.findSessionByAccessToken(result.session.accessToken)
      ).not.toBeNull()
      expect(
        await authService.findSessionByAccessToken(created.accessToken)
      ).toBeNull()
    }))

  it('does not delete an idle refreshed session when the user logs in elsewhere', () =>
    withTestDb(async () => {
      const user = await createUser({ role: 'admin' })
      const first = await authService.createSession(user.id, 'admin')
      const refreshed = await authService.refreshSession(first.refreshToken)
      if (refreshed?.kind !== 'rotated') throw new Error('expected rotation')

      // The access token went stale long ago; the session did not.
      await database()
        .update(sessions)
        .set({ accessExpiresAt: new Date(Date.now() - DAY) })
        .where(eq(sessions.id, first.id))

      await authService.createSession(user.id, 'admin') // login on another device

      const again = await authService.refreshSession(
        refreshed.session.refreshToken
      )
      expect(again?.kind).toBe('rotated')
    }))

  it('accepts the just-rotated refresh token during the grace window, once rotated away', () =>
    withTestDb(async () => {
      const user = await createUser({ role: 'student' })
      const created = await authService.createSession(user.id, 'student')

      const [a, b] = await Promise.all([
        authService.refreshSession(created.refreshToken),
        authService.refreshSession(created.refreshToken)
      ])

      expect([a?.kind, b?.kind].sort()).toEqual(['grace', 'rotated'])
      expect(a?.user.id).toBe(user.id)
      expect(b?.user.id).toBe(user.id)
    }))

  it('refuses the previous refresh token after the grace window', () =>
    withTestDb(async () => {
      const user = await createUser({ role: 'student' })
      const created = await authService.createSession(user.id, 'student')
      await authService.refreshSession(created.refreshToken)

      await database()
        .update(sessions)
        .set({ refreshRotatedAt: new Date(Date.now() - 10 * 60 * 1000) })
        .where(eq(sessions.id, created.id))

      expect(await authService.refreshSession(created.refreshToken)).toBeNull()
    }))

  it('refuses to refresh an expired session', () =>
    withTestDb(async () => {
      const user = await createUser({ role: 'student' })
      const created = await authService.createSession(user.id, 'student')

      await database()
        .update(sessions)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(sessions.id, created.id))

      expect(await authService.refreshSession(created.refreshToken)).toBeNull()
    }))
})
