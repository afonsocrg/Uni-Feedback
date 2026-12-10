import {
  findDegreeSlugRedirect,
  findDegreeTaughtAt,
  getDegreeSchools
} from '@uni-feedback/db'
import {
  degreeSlugRedirects,
  degreeStats,
  degreesPartnerUnits,
  facultyDegreesView,
  simgesUnits
} from '@uni-feedback/db/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addDegreePartner,
  createApprovedFeedback,
  createAuthenticatedUser,
  createCourse,
  createDegree,
  createFaculty,
  createSimgesUnit,
  initDegreeStats
} from '../../../test/helpers'
import {
  cleanAllTables,
  getTestDb,
  testEnv,
  withTestDb
} from '../../../test/setup'
import { ChatRetrievalService } from '../../services/chatRetrievalService'
import { DegreeService } from '../../services/degreeService'
import { app } from '../router'

/**
 * Joint degrees (migration 0069, skill `joint-degrees`): a degree has one
 * primary faculty (`degrees.faculty_id`) and partner schools in
 * `mtm_degrees__partner_units`. A partner that is one of our faculties
 * (`simges_units.faculty_id`) lists the degree as its own.
 */
describe('Joint degrees', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  /**
   * FMUL teaches LCN with FFUL (on the site) and FMH (not on the site).
   * NMS has its own LCN, with the same slug, unrelated.
   */
  async function seed() {
    const fmul = await createFaculty({
      name: 'Faculdade de Medicina',
      shortName: 'FMUL',
      slug: 'fmul'
    })
    const fful = await createFaculty({
      name: 'Faculdade de Farmácia',
      shortName: 'FFUL',
      slug: 'fful'
    })
    const nms = await createFaculty({
      name: 'NOVA Medical School',
      shortName: 'NMS',
      slug: 'nms'
    })
    const lcn = await createDegree(fmul.id, {
      name: 'Licenciatura em Ciências da Nutrição',
      acronym: 'LCN',
      slug: 'lcn'
    })
    const nmsLcn = await createDegree(nms.id, {
      name: 'Licenciatura em Ciências da Nutrição',
      acronym: 'LCN',
      slug: 'lcn'
    })
    const ffulOwn = await createDegree(fful.id, {
      name: 'Mestrado Integrado em Ciências Farmacêuticas',
      acronym: 'MICF',
      slug: 'micf'
    })
    const fmulUnit = await createSimgesUnit({
      simgesKey: 'uo/223',
      name: 'Faculdade de Medicina da Universidade de Lisboa',
      facultyId: fmul.id
    })
    const ffulUnit = await createSimgesUnit({
      simgesKey: 'uo/221',
      name: 'Faculdade de Farmácia da Universidade de Lisboa',
      facultyId: fful.id
    })
    const fmh = await createSimgesUnit({
      simgesKey: 'uo/226',
      name: 'Faculdade de Motricidade Humana',
      universityName: 'Universidade de Lisboa'
    })
    await addDegreePartner(lcn.id, ffulUnit.id)
    await addDegreePartner(lcn.id, fmh.id)
    const course = await createCourse(lcn.id, {
      name: 'Bioquímica da Nutrição',
      acronym: 'BQN'
    })
    await createCourse(ffulOwn.id, { name: 'Farmacologia', acronym: 'FAR' })
    await createCourse(nmsLcn.id, { name: 'Dietética', acronym: 'DIE' })
    return {
      fmul,
      fful,
      nms,
      lcn,
      nmsLcn,
      ffulOwn,
      fmulUnit,
      ffulUnit,
      fmh,
      course
    }
  }

  describe('getDegreeSchools', () => {
    it('lists the primary first, then partners on the site, then the rest', async () => {
      await withTestDb(async () => {
        const { lcn, fmul, fful } = await seed()
        const schools = (await getDegreeSchools([lcn.id])).get(lcn.id) ?? []
        expect(
          schools.map((s) => [s.faculty?.id ?? null, s.isPrimary])
        ).toEqual([
          [fmul.id, true],
          [fful.id, false],
          [null, false]
        ])
        // Off the site: name, university and a link (its SIMGES page without a website)
        expect(schools[2]).toMatchObject({
          name: 'Faculdade de Motricidade Humana',
          universityName: 'Universidade de Lisboa',
          externalUrl: 'https://www.dges.gov.pt/guias/detalhes_uo/226'
        })
      })
    })

    it('prefers the website over the SIMGES page for an off-site school', async () => {
      await withTestDb(async () => {
        const { lcn, fmh } = await seed()
        await getTestDb()
          .update(simgesUnits)
          .set({ url: 'https://www.fmh.ulisboa.pt' })
          .where(eq(simgesUnits.id, fmh.id))
        const schools = (await getDegreeSchools([lcn.id])).get(lcn.id) ?? []
        expect(schools.at(-1)?.externalUrl).toBe('https://www.fmh.ulisboa.pt')
      })
    })

    it('leaves out a degree that is not joint (no note to show)', async () => {
      await withTestDb(async () => {
        const { nmsLcn, lcn } = await seed()
        const schools = await getDegreeSchools([nmsLcn.id, lcn.id])
        expect(schools.has(nmsLcn.id)).toBe(false)
        expect(schools.get(lcn.id)).toHaveLength(3)
      })
    })

    it("leaves out a degree whose only partner is the primary's own unit", async () => {
      await withTestDb(async () => {
        const { fmul, fmulUnit } = await seed()
        const solo = await createDegree(fmul.id, {
          name: 'Mestrado em Nutrição Clínica',
          acronym: 'MNC',
          slug: 'mnc'
        })
        await addDegreePartner(solo.id, fmulUnit.id)
        expect((await getDegreeSchools([solo.id])).has(solo.id)).toBe(false)
      })
    })
  })

  describe('a unit that stands for several of our faculties (ISCTE)', () => {
    it("takes the partner's school from the row, not the unit", async () => {
      await withTestDb(async () => {
        const { lcn, fmul, fful } = await seed()
        const espp = await createFaculty({ shortName: 'ESPP', slug: 'espp' })
        await createFaculty({ shortName: 'IBS', slug: 'ibs' })
        // One registry unit for every ISCTE school: no faculty of its own
        const iscte = await createSimgesUnit({
          simgesKey: 'ies/112',
          name: 'ISCTE - Instituto Universitário de Lisboa'
        })
        await addDegreePartner(lcn.id, iscte.id, espp.id)

        const schools = (await getDegreeSchools([lcn.id])).get(lcn.id) ?? []
        expect(schools.map((s) => s.faculty?.shortName ?? s.name)).toEqual([
          'FMUL',
          'ESPP',
          'FFUL',
          'Faculdade de Motricidade Humana'
        ])
        expect(schools[1].externalUrl).toBeNull()
        expect((await findDegreeTaughtAt(espp.id, 'lcn'))?.id).toBe(lcn.id)
        const pairs = await getTestDb()
          .select()
          .from(facultyDegreesView)
          .where(eq(facultyDegreesView.degreeId, lcn.id))
        expect(pairs.map((p) => p.facultyId).sort()).toEqual(
          [fmul.id, espp.id, fful.id].sort()
        )
      })
    })

    it('a row naming the primary itself adds nothing', async () => {
      await withTestDb(async () => {
        const { fmul } = await seed()
        const solo = await createDegree(fmul.id, {
          name: 'Mestrado em Nutrição Clínica',
          acronym: 'MNC',
          slug: 'mnc'
        })
        const iscte = await createSimgesUnit({ simgesKey: 'ies/112' })
        await addDegreePartner(solo.id, iscte.id, fmul.id)
        expect((await getDegreeSchools([solo.id])).has(solo.id)).toBe(false)
      })
    })
  })

  describe('findDegreeTaughtAt', () => {
    it('finds a joint degree under a partner faculty', async () => {
      await withTestDb(async () => {
        const { fful, lcn } = await seed()
        const found = await findDegreeTaughtAt(fful.id, 'lcn')
        expect(found?.id).toBe(lcn.id)
      })
    })

    it("prefers the faculty's own degree when a partner's has the same slug", async () => {
      await withTestDb(async () => {
        const { nms, nmsLcn, lcn } = await seed()
        // Make NMS a partner of FMUL's LCN too: its own LCN must still win
        const nmsUnit = await createSimgesUnit({
          simgesKey: 'uo/999',
          facultyId: nms.id
        })
        await addDegreePartner(lcn.id, nmsUnit.id)
        const found = await findDegreeTaughtAt(nms.id, 'lcn')
        expect(found?.id).toBe(nmsLcn.id)
      })
    })

    it('finds nothing at a faculty that does not teach it', async () => {
      await withTestDb(async () => {
        const { fful } = await seed()
        const other = await createFaculty({ shortName: 'X', slug: 'x' })
        expect(await findDegreeTaughtAt(other.id, 'lcn')).toBeNull()
        expect(await findDegreeTaughtAt(fful.id, 'nope')).toBeNull()
      })
    })
  })

  describe('findDegreeSlugRedirect', () => {
    it("keeps a partner faculty in the URL for a joint degree's old slug", async () => {
      await withTestDb(async () => {
        const { fmul, lcn } = await seed()
        await getTestDb()
          .insert(degreeSlugRedirects)
          .values({ facultyId: fmul.id, oldSlug: 'nutricao', degreeId: lcn.id })
        expect(await findDegreeSlugRedirect('fful', 'nutricao')).toEqual({
          facultySlug: 'fful',
          degreeSlug: 'lcn'
        })
        expect(await findDegreeSlugRedirect('fmul', 'nutricao')).toEqual({
          facultySlug: 'fmul',
          degreeSlug: 'lcn'
        })
      })
    })

    it('sends an old slug at a faculty outside the degree to its primary', async () => {
      await withTestDb(async () => {
        const { nms, lcn } = await seed()
        await getTestDb()
          .insert(degreeSlugRedirects)
          .values({ facultyId: nms.id, oldSlug: 'moved', degreeId: lcn.id })
        expect(await findDegreeSlugRedirect('nms', 'moved')).toEqual({
          facultySlug: 'fmul',
          degreeSlug: 'lcn'
        })
      })
    })

    it("prefers the faculty's own old slug when two redirects share it", async () => {
      await withTestDb(async () => {
        const { fmul, fful, lcn, ffulOwn } = await seed()
        await getTestDb()
          .insert(degreeSlugRedirects)
          .values([
            { facultyId: fmul.id, oldSlug: 'old', degreeId: lcn.id },
            { facultyId: fful.id, oldSlug: 'old', degreeId: ffulOwn.id }
          ])
        expect(await findDegreeSlugRedirect('fful', 'old')).toEqual({
          facultySlug: 'fful',
          degreeSlug: 'micf'
        })
        expect(await findDegreeSlugRedirect('fmul', 'old')).toEqual({
          facultySlug: 'fmul',
          degreeSlug: 'lcn'
        })
      })
    })

    it('needs no redirect for the current partner URL', async () => {
      await withTestDb(async () => {
        await seed()
        expect(await findDegreeSlugRedirect('fful', 'lcn')).toBeNull()
        expect(await findDegreeSlugRedirect('nms', 'lcn')).toBeNull()
      })
    })
  })

  describe('GET /faculties/:id/degrees (the sign-up degree picker)', () => {
    it("lists a partner's joint degrees next to its own", async () => {
      await withTestDb(async () => {
        const { fful, lcn, ffulOwn } = await seed()
        const res = await app.request(
          `/faculties/${fful.id}/degrees`,
          {},
          testEnv
        )
        expect(res.status).toBe(200)
        const ids = ((await res.json()) as { id: number }[]).map((d) => d.id)
        expect(ids.sort()).toEqual([lcn.id, ffulOwn.id].sort())
      })
    })

    it('keeps the degree under its primary', async () => {
      await withTestDb(async () => {
        const { fmul, lcn } = await seed()
        const res = await app.request(
          `/faculties/${fmul.id}/degrees`,
          {},
          testEnv
        )
        const ids = ((await res.json()) as { id: number }[]).map((d) => d.id)
        expect(ids).toEqual([lcn.id])
      })
    })

    it('does not leak a joint degree to a faculty outside it', async () => {
      await withTestDb(async () => {
        const { nms, nmsLcn } = await seed()
        const res = await app.request(
          `/faculties/${nms.id}/degrees`,
          {},
          testEnv
        )
        const ids = ((await res.json()) as { id: number }[]).map((d) => d.id)
        expect(ids).toEqual([nmsLcn.id])
      })
    })
  })

  describe('search', () => {
    it("course search by a partner faculty finds the joint degree's courses", async () => {
      await withTestDb(async () => {
        const { fful, course } = await seed()
        const res = await app.request(
          `/courses/search?faculty_id=${fful.id}&limit=50`,
          {},
          testEnv
        )
        expect(res.status).toBe(200)
        const body = (await res.json()) as {
          courses: { id: number; faculty: { shortName: string } }[]
        }
        const found = body.courses.find((c) => c.id === course.id)
        expect(found).toBeDefined()
        // The course still names its primary faculty
        expect(found?.faculty.shortName).toBe('FMUL')
        expect(body.courses.map((c) => c.faculty.shortName)).toContain('FFUL')
      })
    })

    it("faculty search counts a partner's joint degree reviews", async () => {
      await withTestDb(async () => {
        const { fful, lcn, course } = await seed()
        const { user } = await createAuthenticatedUser()
        await createApprovedFeedback(course.id, { userId: user.id })
        await initDegreeStats(lcn.id, 1)
        await getTestDb()
          .update(degreeStats)
          .set({ feedbackCount: 1 })
          .where(eq(degreeStats.degreeId, lcn.id))
        const res = await app.request('/faculties/search?q=FFUL', {}, testEnv)
        const body = (await res.json()) as {
          faculties: { id: number; reviewCount: number }[]
        }
        expect(body.faculties.find((f) => f.id === fful.id)?.reviewCount).toBe(
          1
        )
      })
    })
  })

  describe('GET /admin/degrees/:id', () => {
    it('shows the partner schools, read only', async () => {
      await withTestDb(async () => {
        const { lcn, fful } = await seed()
        const { cookie } = await createAuthenticatedUser('admin')
        const res = await app.request(
          `/admin/degrees/${lcn.id}`,
          { headers: { Cookie: cookie } },
          testEnv
        )
        expect(res.status).toBe(200)
        const body = (await res.json()) as {
          partners: { facultyId: number | null; name: string }[]
        }
        expect(body.partners).toEqual([
          expect.objectContaining({ facultyId: fful.id, shortName: 'FFUL' }),
          expect.objectContaining({
            facultyId: null,
            name: 'Faculdade de Motricidade Humana'
          })
        ])
      })
    })

    it("shows every stored row, a unit of the primary's own faculty too", async () => {
      await withTestDb(async () => {
        const { lcn, fmul, fmulUnit } = await seed()
        await addDegreePartner(lcn.id, fmulUnit.id)
        const { cookie } = await createAuthenticatedUser('admin')
        const res = await app.request(
          `/admin/degrees/${lcn.id}`,
          { headers: { Cookie: cookie } },
          testEnv
        )
        const body = (await res.json()) as {
          partners: { facultyId: number | null; simgesKey: string | null }[]
        }
        expect(body.partners).toHaveLength(3)
        expect(body.partners).toContainEqual(
          expect.objectContaining({ facultyId: fmul.id, simgesKey: 'uo/223' })
        )
      })
    })
  })

  describe('chat and degree lists by faculty', () => {
    it('chat degree search scoped to a partner finds the joint degree, labelled by its primary', async () => {
      await withTestDb(async () => {
        const { lcn, ffulOwn, nmsLcn } = await seed()
        const res = await new ChatRetrievalService().searchDegrees({
          facultyName: 'FFUL'
        })
        const ids = res.degrees.map((d) => d.degreeId)
        expect(ids.sort()).toEqual([lcn.id, ffulOwn.id].sort())
        expect(ids).not.toContain(nmsLcn.id)
        expect(
          res.degrees.find((d) => d.degreeId === lcn.id)?.facultyShortName
        ).toBe('FMUL')
      })
    })

    it('chat faculty list counts a joint degree at every school, once each', async () => {
      await withTestDb(async () => {
        const { fful, fmul, fmulUnit, lcn } = await seed()
        // A second FFUL unit and a stray row on FMUL's own unit: no extra count
        const ffulUnit2 = await createSimgesUnit({
          simgesKey: 'uo/9221',
          name: 'Farmácia (polo 2)',
          facultyId: fful.id
        })
        await addDegreePartner(lcn.id, ffulUnit2.id)
        await addDegreePartner(lcn.id, fmulUnit.id)
        const list = await new ChatRetrievalService().listFaculties()
        const count = (id: number) => list.find((f) => f.id === id)?.degreeCount
        expect(count(fful.id)).toBe(2)
        expect(count(fmul.id)).toBe(1)
      })
    })

    it('DegreeService applies faculty id and short name together', async () => {
      await withTestDb(async () => {
        const { fful, lcn, ffulOwn } = await seed()
        const svc = new DegreeService(testEnv)
        const both = await svc.getDegreesWithCounts({
          facultyId: fful.id,
          facultyShortName: 'FFUL',
          onlyWithCourses: false
        })
        expect(both.map((d) => d.id).sort()).toEqual(
          [lcn.id, ffulOwn.id].sort()
        )
        const mismatch = await svc.getDegreesWithCounts({
          facultyId: fful.id,
          facultyShortName: 'NMS',
          onlyWithCourses: false
        })
        expect(mismatch).toEqual([])
      })
    })

    it('DegreeService by faculty short name includes partner degrees', async () => {
      await withTestDb(async () => {
        const { lcn, ffulOwn } = await seed()
        const rows = await new DegreeService(testEnv).getDegreesWithCounts({
          facultyShortName: 'FFUL',
          onlyWithCourses: false
        })
        expect(rows.map((d) => d.id).sort()).toEqual(
          [lcn.id, ffulOwn.id].sort()
        )
      })
    })
  })

  describe('admin per-faculty views', () => {
    it("GET /admin/faculties/:id lists only the faculty's own degrees (admin stays by primary)", async () => {
      await withTestDb(async () => {
        const { fful, ffulOwn } = await seed()
        const { cookie } = await createAuthenticatedUser('admin')
        const res = await app.request(
          `/admin/faculties/${fful.id}`,
          { headers: { Cookie: cookie } },
          testEnv
        )
        expect(res.status).toBe(200)
        const body = (await res.json()) as {
          degrees: { id: number; courseCount: number }[]
        }
        expect(body.degrees.map((d) => [d.id, d.courseCount])).toEqual([
          [ffulOwn.id, 1]
        ])
      })
    })
  })

  describe('migration 0069 constraints', () => {
    it('SIMGES units only take http(s) links', async () => {
      await withTestDb(async () => {
        await expect(
          createSimgesUnit({
            simgesKey: 'uo/9001',
            name: 'Escola X',
            url: 'javascript:alert(1)'
          })
        ).rejects.toThrow()
        await expect(
          createSimgesUnit({
            simgesKey: 'uo/9002',
            name: 'Escola Y',
            url: 'www.escola-y.pt'
          })
        ).rejects.toThrow()
        await expect(
          createSimgesUnit({
            simgesKey: 'uo/9003',
            name: 'Escola Z',
            url: 'https://www.escola-z.pt'
          })
        ).resolves.toBeDefined()
      })
    })

    it('faculty_degrees: primary once, each partner faculty once, never the primary as its own partner', async () => {
      await withTestDb(async () => {
        const { lcn, fmul, fful, fmulUnit } = await seed()
        // FFUL a partner through a second unit, and a row on FMUL's own unit
        const ffulUnit2 = await createSimgesUnit({
          simgesKey: 'uo/9221',
          facultyId: fful.id
        })
        await addDegreePartner(lcn.id, ffulUnit2.id)
        await addDegreePartner(lcn.id, fmulUnit.id)
        const rows = await getTestDb()
          .select()
          .from(facultyDegreesView)
          .where(eq(facultyDegreesView.degreeId, lcn.id))
        expect(
          rows
            .map((r) => [r.facultyId, r.isPrimary])
            .sort((a, b) => Number(a[0]) - Number(b[0]))
        ).toEqual(
          [
            [fmul.id, true],
            [fful.id, false]
          ].sort((a, b) => Number(a[0]) - Number(b[0]))
        )
      })
    })

    it('rejects a SIMGES key that is not uo/N or ies/N', async () => {
      await withTestDb(async () => {
        await expect(
          createSimgesUnit({ simgesKey: 'cursos/123' })
        ).rejects.toThrow()
      })
    })

    it('rejects a second unit with the same SIMGES key', async () => {
      await withTestDb(async () => {
        await createSimgesUnit({ simgesKey: 'uo/1' })
        await expect(createSimgesUnit({ simgesKey: 'uo/1' })).rejects.toThrow()
      })
    })

    it('removes partner rows with their degree, and unlinks a deleted faculty', async () => {
      await withTestDb(async () => {
        const { lcn, fmh } = await seed()
        const db = getTestDb()
        // A faculty with one empty degree, both safe to delete
        const other = await createFaculty({ shortName: 'OTH', slug: 'oth' })
        const otherDegree = await createDegree(other.id, { slug: 'tmp' })
        const otherUnit = await createSimgesUnit({
          simgesKey: 'uo/362',
          facultyId: other.id
        })
        await addDegreePartner(otherDegree.id, fmh.id)
        const { degrees, faculties } = await import('@uni-feedback/db/schema')
        await db.delete(degrees).where(eq(degrees.id, otherDegree.id))
        const left = await db
          .select()
          .from(degreesPartnerUnits)
          .where(eq(degreesPartnerUnits.simgesUnitId, fmh.id))
        expect(left.map((r) => r.degreeId)).toEqual([lcn.id])

        await db.delete(faculties).where(eq(faculties.id, other.id))
        const [unit] = await db
          .select()
          .from(simgesUnits)
          .where(eq(simgesUnits.id, otherUnit.id))
        expect(unit.facultyId).toBeNull()
      })
    })

    it('rejects a partner row whose source is not simges or manual', async () => {
      await withTestDb(async () => {
        const { lcn, fmulUnit } = await seed()
        await expect(
          getTestDb()
            .insert(degreesPartnerUnits)
            .values({
              degreeId: lcn.id,
              simgesUnitId: fmulUnit.id,
              source: 'guess' as never
            })
        ).rejects.toThrow()
      })
    })
  })
})
