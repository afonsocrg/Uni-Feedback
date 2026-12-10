import { beforeEach, describe, expect, it } from 'vitest'
import {
  createAuthenticatedUser,
  createCourse,
  createDegree,
  createFaculty
} from '../../../../../test/helpers'
import { cleanAllTables, testEnv, withTestDb } from '../../../../../test/setup'
import { app } from '../../../../routes/router'

/**
 * `sort_by` / `sort_dir` on the admin degrees list. Routed through the real
 * app so the query validation (the sort allow-list) is exercised too.
 */
describe('GET /admin/degrees sorting', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  async function seed() {
    const zeta = await createFaculty({
      name: 'Zeta Faculty',
      shortName: 'ZF',
      slug: 'zeta'
    })
    const alphaFaculty = await createFaculty({
      name: 'Alpha Faculty',
      shortName: 'AF',
      slug: 'alpha'
    })
    // Names A to Z: alpha, beta, gamma. Acronyms and faculties run otherwise.
    const alpha = await createDegree(zeta.id, {
      name: 'Alpha',
      acronym: 'C',
      slug: 'alpha'
    })
    const beta = await createDegree(alphaFaculty.id, {
      name: 'Beta',
      acronym: 'A',
      slug: 'beta'
    })
    const gamma = await createDegree(zeta.id, {
      name: 'Gamma',
      acronym: 'B',
      slug: 'gamma'
    })
    await createCourse(gamma.id, { name: 'G1', acronym: 'G1' })
    await createCourse(gamma.id, { name: 'G2', acronym: 'G2' })
    await createCourse(alpha.id, { name: 'A1', acronym: 'A1' })
    const { cookie } = await createAuthenticatedUser('admin')
    return { alpha, beta, gamma, cookie }
  }

  async function ids(path: string, cookie: string) {
    const res = await app.request(
      path,
      { headers: { Cookie: cookie } },
      testEnv
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    return body.data.map((d: { id: number }) => d.id)
  }

  it('defaults to alphabetical', async () => {
    await withTestDb(async () => {
      const { alpha, beta, gamma, cookie } = await seed()
      expect(await ids('/admin/degrees', cookie)).toEqual([
        alpha.id,
        beta.id,
        gamma.id
      ])
    })
  })

  it('sorts by acronym, ascending by default', async () => {
    await withTestDb(async () => {
      const { alpha, beta, gamma, cookie } = await seed()
      expect(await ids('/admin/degrees?sort_by=acronym', cookie)).toEqual([
        beta.id,
        gamma.id,
        alpha.id
      ])
    })
  })

  it('sorts by faculty, breaking ties by name', async () => {
    await withTestDb(async () => {
      const { alpha, beta, gamma, cookie } = await seed()
      expect(
        await ids('/admin/degrees?sort_by=faculty&sort_dir=desc', cookie)
      ).toEqual([alpha.id, gamma.id, beta.id])
    })
  })

  it('sorts by course count in both directions', async () => {
    await withTestDb(async () => {
      const { alpha, beta, gamma, cookie } = await seed()
      expect(
        await ids('/admin/degrees?sort_by=course_count&sort_dir=desc', cookie)
      ).toEqual([gamma.id, alpha.id, beta.id])
      expect(
        await ids('/admin/degrees?sort_by=course_count&sort_dir=asc', cookie)
      ).toEqual([beta.id, alpha.id, gamma.id])
    })
  })

  it('rejects a column outside the allow-list', async () => {
    await withTestDb(async () => {
      const { cookie } = await seed()
      const res = await app.request(
        '/admin/degrees?sort_by=created_at',
        { headers: { Cookie: cookie } },
        testEnv
      )
      expect(res.status).toBe(400)
    })
  })
})
