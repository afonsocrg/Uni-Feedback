import { LEGACY_INSTAGRAM_BONUS_REFERENCE_ID } from '@services/pointService'
import { database } from '@uni-feedback/db'
import { pointRegistry, users } from '@uni-feedback/db/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { createAuthenticatedUser } from '../../../../test/helpers'
import { cleanAllTables, testEnv, withTestDb } from '../../../../test/setup'
import { app } from '../../router'

/**
 * The Instagram bonus is no longer awarded (perks D21), and points already
 * given are never taken away (D18). The handle itself is still saved.
 */
describe('Profile Instagram routes', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  const request = (cookie: string, method: 'PUT' | 'DELETE', body?: unknown) =>
    app.request(
      '/profile/instagram',
      {
        method,
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      },
      testEnv
    )

  const pointRows = (userId: number) =>
    database()
      .select()
      .from(pointRegistry)
      .where(eq(pointRegistry.userId, userId))

  it('saves the handle and awards no points', async () => {
    await withTestDb(async () => {
      const { user, cookie } = await createAuthenticatedUser()

      const res = await request(cookie, 'PUT', { handle: '@alice.ig' })
      expect(res.status).toBe(200)

      const [row] = await database()
        .select()
        .from(users)
        .where(eq(users.id, user.id))
      expect(row.instagramHandle).toBe('alice.ig')
      expect(await pointRows(user.id)).toHaveLength(0)
    })
  })

  it('keeps an Instagram bonus given before, when unlinking', async () => {
    await withTestDb(async () => {
      const { user, cookie } = await createAuthenticatedUser()
      await database()
        .update(users)
        .set({ instagramHandle: 'alice.ig' })
        .where(eq(users.id, user.id))
      await database().insert(pointRegistry).values({
        userId: user.id,
        amount: 20,
        sourceType: 'bonus',
        referenceId: LEGACY_INSTAGRAM_BONUS_REFERENCE_ID,
        comment: 'Bonus for linking Instagram handle'
      })

      const res = await request(cookie, 'DELETE')
      expect(res.status).toBe(200)

      const [row] = await database()
        .select()
        .from(users)
        .where(eq(users.id, user.id))
      expect(row.instagramHandle).toBeNull()
      const points = await pointRows(user.id)
      expect(points).toHaveLength(1)
      expect(points[0].amount).toBe(20)
    })
  })
})
