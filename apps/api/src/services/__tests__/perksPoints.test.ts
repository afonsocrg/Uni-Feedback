import { perks } from '@uni-feedback/db'
import { beforeEach, describe, expect, it } from 'vitest'
import { createLevel, createUser, givePoints } from '../../../test/helpers'
import { cleanAllTables, withTestDb } from '../../../test/setup'

/** Perk points: every source, since the previous window's start (D14, D15). */

describe('perkWindowStart', () => {
  it.each([
    // Mid-winter: current window 2026-09-01, so points count from 2026-03-01
    // (Lisbon is on UTC in March).
    ['2027-02-10T12:00:00Z', '2026-03-01T00:00:00.000Z'],
    // Summer: current window 2027-03-01, previous 2026-09-01 (Lisbon is on
    // UTC+1 in September).
    ['2027-07-15T12:00:00Z', '2026-08-31T23:00:00.000Z'],
    // 1 September begins at 23:00 UTC the day before, Lisbon time.
    ['2027-08-31T22:59:59Z', '2026-08-31T23:00:00.000Z'],
    ['2027-08-31T23:00:00Z', '2027-03-01T00:00:00.000Z'],
    // 1 March at midnight, Lisbon on UTC.
    ['2027-02-28T23:59:59Z', '2026-03-01T00:00:00.000Z'],
    ['2027-03-01T00:00:00Z', '2026-08-31T23:00:00.000Z'],
    // Leap year: 29 Feb is still the winter window.
    ['2028-02-29T12:00:00Z', '2027-03-01T00:00:00.000Z'],
    // Right after both DST changes (last Sundays of March and October).
    ['2027-03-28T02:30:00Z', '2026-08-31T23:00:00.000Z'],
    ['2027-10-31T02:30:00Z', '2027-03-01T00:00:00.000Z'],
    // January: current window started last September.
    ['2027-01-01T00:30:00Z', '2026-03-01T00:00:00.000Z']
  ])('at %s counts from %s', (now, expected) => {
    expect(perks.perkWindowStart(new Date(now)).toISOString()).toBe(expected)
  })
})

describe('getPerkPoints', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  const now = new Date('2027-02-10T12:00:00Z')
  const start = new Date('2026-03-01T00:00:00Z')

  it('sums every point since the window start, with the levels', async () => {
    await withTestDb(async () => {
      const level1 = await createLevel({ rank: 1, minPoints: 40 })
      const level2 = await createLevel({ rank: 2, minPoints: 150 })
      const user = await createUser()
      const other = await createUser()
      await givePoints(user.id, 500, new Date(start.getTime() - 1000))
      await givePoints(user.id, 20, start)
      await givePoints(user.id, 15, new Date('2026-11-01T10:00:00Z'))
      await givePoints(user.id, 10, new Date('2027-02-01T10:00:00Z'))
      // A row zeroed by unapproval counts as nothing.
      await givePoints(user.id, 0, new Date('2027-01-05T10:00:00Z'))
      await givePoints(other.id, 100, new Date('2027-01-05T10:00:00Z'))

      const result = await perks.getPerkPoints(user.id, now)

      expect(result.points).toBe(45)
      expect(result.countsSince.toISOString()).toBe(start.toISOString())
      expect(result.level?.id).toBe(level1.id)
      expect(result.nextLevel?.id).toBe(level2.id)
    })
  })

  it('gives 0 points and no level to a student without points', async () => {
    await withTestDb(async () => {
      const level1 = await createLevel({ rank: 1, minPoints: 40 })
      const user = await createUser()

      const result = await perks.getPerkPoints(user.id, now)

      expect(result.points).toBe(0)
      expect(result.level).toBeNull()
      expect(result.nextLevel?.id).toBe(level1.id)
    })
  })
})
