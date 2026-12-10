import { getDegreeReviewerDomains } from '@uni-feedback/db'
import { degrees, feedbackFull, simgesUnits } from '@uni-feedback/db/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addDegreePartner,
  createAuthCookie,
  createCourse,
  createDegree,
  createFaculty,
  createSession,
  createSimgesUnit,
  createUser
} from '../../../test/helpers'
import {
  cleanAllTables,
  getTestDb,
  testEnv,
  withTestDb
} from '../../../test/setup'
import { app } from '../router'

/**
 * Who may review a course (skill `joint-degrees`). The login email is the
 * proof of which school a student is at. A course of a joint degree accepts
 * the emails of every school on the site that teaches the degree, not only
 * its primary's: an FFUL student reviews FMUL's LCN, an FCUL student reviews
 * FLUL's Estudos Gerais. Nothing else is relaxed: the partnership covers that
 * degree only.
 */

// The domain check is skipped in development
const prodEnv: Env = { ...testEnv, NODE_ENV: 'production' }

const VALID_BODY = { rating: 4, workloadRating: 3, schoolYear: 2024 }

describe('Joint degrees: who may review a course', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  async function faculty(shortName: string, emailSuffixes: string[] | null) {
    return createFaculty({
      name: `Faculdade ${shortName}`,
      shortName,
      slug: shortName.toLowerCase(),
      emailSuffixes
    })
  }

  /**
   * ULisboa, simplified (real partnerships as on prod 2026-12-10, some left
   * out; email domains are made up):
   * - LCN: FMUL's, with FFUL (on the site) and FMH (not on the site).
   * - Estudos Gerais: FLUL's, with FCUL, FDUL and FPUL (FDUL shares a domain with FLUL).
   * - MICF: FFUL's own degree, not joint.
   * - NMS's LCN: same name and slug as FMUL's, unrelated.
   */
  async function seed() {
    const fmul = await faculty('FMUL', ['campus.ul.pt'])
    const fful = await faculty('FFUL', ['edu.ff.ulisboa.pt'])
    const flul = await faculty('FLUL', [
      'campus.ul.pt',
      'edu.letras.ulisboa.pt'
    ])
    const fcul = await faculty('FCUL', ['alunos.fc.ul.pt'])
    const fpul = await faculty('FPUL', ['edu.psicologia.ulisboa.pt'])
    const nms = await faculty('NMS', ['nms.unl.pt'])

    const unit = async (key: string, facultyId?: number) =>
      createSimgesUnit({ simgesKey: key, facultyId })
    await unit('uo/223', fmul.id)
    const ffulUnit = await unit('uo/221', fful.id)
    const flulUnit = await unit('uo/222', flul.id)
    const fculUnit = await unit('uo/220', fcul.id)
    const fpulUnit = await unit('uo/225', fpul.id)
    const fdul = await faculty('FDUL', ['campus.ul.pt'])
    const fdulUnit = await unit('uo/224', fdul.id)
    const fmh = await unit('uo/226')

    const lcn = await createDegree(fmul.id, { acronym: 'LCN', slug: 'lcn' })
    await addDegreePartner(lcn.id, ffulUnit.id)
    await addDegreePartner(lcn.id, fmh.id)

    const eg = await createDegree(flul.id, { acronym: 'EG', slug: 'eg' })
    await addDegreePartner(eg.id, fculUnit.id)
    await addDegreePartner(eg.id, fdulUnit.id)
    await addDegreePartner(eg.id, fpulUnit.id)
    // A stray partner row pointing back at the primary's own unit changes nothing
    await addDegreePartner(eg.id, flulUnit.id)

    const micf = await createDegree(fful.id, { acronym: 'MICF', slug: 'micf' })
    const nmsLcn = await createDegree(nms.id, { acronym: 'LCN', slug: 'lcn' })

    return {
      fmul,
      fdul,
      fful,
      flul,
      fcul,
      fpul,
      nms,
      lcn,
      eg,
      micf,
      nmsLcn,
      lcnCourse: await createCourse(lcn.id, { acronym: 'BQN', slug: 'bqn' }),
      egCourse: await createCourse(eg.id, { acronym: 'FIL', slug: 'fil' }),
      micfCourse: await createCourse(micf.id, { acronym: 'FAR', slug: 'far' }),
      nmsCourse: await createCourse(nmsLcn.id, { acronym: 'DIE', slug: 'die' })
    }
  }

  /** POST a review of `courseId` as a new student signed in with `email`. */
  async function review(courseId: number, email: string, env = prodEnv) {
    const user = await createUser({ email })
    const session = await createSession(user.id)
    const res = await app.request(
      `/courses/${courseId}/feedback`,
      {
        method: 'POST',
        body: JSON.stringify(VALID_BODY),
        headers: {
          'Content-Type': 'application/json',
          Cookie: createAuthCookie(session.accessToken)
        }
      },
      env
    )
    return { res, user }
  }

  async function expectAccepted(courseId: number, email: string) {
    const { res, user } = await review(courseId, email)
    expect(res.status, `${email} reviewing course ${courseId}`).toBe(201)
    const saved = await getTestDb()
      .select()
      .from(feedbackFull)
      .where(eq(feedbackFull.userId, user.id))
    expect(saved.map((f) => f.courseId)).toEqual([courseId])
  }

  async function expectRejected(courseId: number, email: string) {
    const { res, user } = await review(courseId, email)
    expect(res.status, `${email} reviewing course ${courseId}`).toBe(400)
    const saved = await getTestDb()
      .select()
      .from(feedbackFull)
      .where(eq(feedbackFull.userId, user.id))
    expect(saved).toEqual([])
    return res
  }

  describe('POST /courses/:id/feedback', () => {
    it("accepts the primary faculty's students, as before", async () => {
      await withTestDb(async () => {
        const { lcnCourse, egCourse, micfCourse } = await seed()
        await expectAccepted(lcnCourse.id, 'a@campus.ul.pt')
        await expectAccepted(egCourse.id, 'b@edu.letras.ulisboa.pt')
        await expectAccepted(micfCourse.id, 'c@edu.ff.ulisboa.pt')
      })
    })

    it("accepts a partner faculty's students on a joint degree (FFUL on FMUL's LCN)", async () => {
      await withTestDb(async () => {
        const { lcnCourse } = await seed()
        await expectAccepted(lcnCourse.id, 'aluno@edu.ff.ulisboa.pt')
      })
    })

    it('accepts every partner of a degree taught by several schools (Estudos Gerais)', async () => {
      await withTestDb(async () => {
        const { egCourse } = await seed()
        await expectAccepted(egCourse.id, 'a@alunos.fc.ul.pt') // FCUL
        await expectAccepted(egCourse.id, 'b@campus.ul.pt') // FDUL (and FLUL)
        await expectAccepted(egCourse.id, 'c@edu.psicologia.ulisboa.pt') // FPUL
      })
    })

    it('matches the domain case-insensitively', async () => {
      await withTestDb(async () => {
        const { lcnCourse } = await seed()
        await expectAccepted(lcnCourse.id, 'Aluno@EDU.FF.ULisboa.PT')
      })
    })

    it('rejects a school that does not teach the degree, naming every accepted domain', async () => {
      await withTestDb(async () => {
        const { lcnCourse } = await seed()
        const res = await expectRejected(lcnCourse.id, 'a@nms.unl.pt')
        const body = (await res.json()) as { error?: string; message?: string }
        const message = body.error ?? body.message ?? JSON.stringify(body)
        expect(message).toContain('@campus.ul.pt')
        expect(message).toContain('@edu.ff.ulisboa.pt')
        expect(message).not.toContain('@nms.unl.pt')
      })
    })

    it('rejects the partner of another joint degree (FFUL is not a partner of Estudos Gerais)', async () => {
      await withTestDb(async () => {
        const { egCourse } = await seed()
        await expectRejected(egCourse.id, 'a@edu.ff.ulisboa.pt')
      })
    })

    it("does not open the partner's own degrees to the primary (FMUL on FFUL's MICF)", async () => {
      await withTestDb(async () => {
        const { micfCourse } = await seed()
        await expectRejected(micfCourse.id, 'a@campus.ul.pt')
      })
    })

    it('does not leak to a degree with the same name and slug elsewhere (NMS LCN)', async () => {
      await withTestDb(async () => {
        const { nmsCourse } = await seed()
        await expectRejected(nmsCourse.id, 'a@edu.ff.ulisboa.pt')
        await expectAccepted(nmsCourse.id, 'b@nms.unl.pt')
      })
    })

    it('rejects an email with no domain match at all', async () => {
      await withTestDb(async () => {
        const { lcnCourse } = await seed()
        await expectRejected(lcnCourse.id, 'someone@gmail.com')
        // A suffix of an accepted domain is not that domain
        await expectRejected(lcnCourse.id, 'a@ff.ulisboa.pt')
      })
    })

    it('a partner removed from the degree stops granting access', async () => {
      await withTestDb(async () => {
        const { lcnCourse } = await seed()
        // Cascade from the unit: the partner row goes too
        await getTestDb()
          .delete(simgesUnits)
          .where(eq(simgesUnits.simgesKey, 'uo/221'))
        await expectRejected(lcnCourse.id, 'a@edu.ff.ulisboa.pt')
      })
    })

    it('a partner row naming the school (a unit that stands for several, ISCTE) grants that school only', async () => {
      await withTestDb(async () => {
        const ista = await faculty('ISTA', ['ista.test'])
        const ibs = await faculty('IBS', ['ibs.test'])
        await faculty('ECSH', ['ecsh.test'])
        // One SIMGES unit for the whole institution, no faculty of its own
        const iscte = await createSimgesUnit({ simgesKey: 'ies/112' })
        const degree = await createDegree(ista.id, { slug: 'joint' })
        await addDegreePartner(degree.id, iscte.id, ibs.id)
        const course = await createCourse(degree.id)
        await expectAccepted(course.id, 'a@ibs.test')
        await expectRejected(course.id, 'b@ecsh.test')
      })
    })

    it('a primary with no domains stays open to any email; a partner does not change that', async () => {
      await withTestDb(async () => {
        const open = await faculty('OPEN', null)
        const fful = await faculty('FFUL', ['edu.ff.ulisboa.pt'])
        const ffulUnit = await createSimgesUnit({
          simgesKey: 'uo/221',
          facultyId: fful.id
        })
        const degree = await createDegree(open.id, { slug: 'open' })
        await addDegreePartner(degree.id, ffulUnit.id)
        const course = await createCourse(degree.id)
        await expectAccepted(course.id, 'anyone@gmail.com')
      })
    })

    it('a partner with no domains set adds nothing, and does not open the degree', async () => {
      await withTestDb(async () => {
        const fmul = await faculty('FMUL', ['campus.ul.pt'])
        const noDomains = await faculty('NODOM', [])
        const unit = await createSimgesUnit({
          simgesKey: 'uo/999',
          facultyId: noDomains.id
        })
        const degree = await createDegree(fmul.id, { slug: 'x' })
        await addDegreePartner(degree.id, unit.id)
        const course = await createCourse(degree.id)
        await expectAccepted(course.id, 'a@campus.ul.pt')
        await expectRejected(course.id, 'a@gmail.com')
      })
    })

    it('skips the check in development', async () => {
      await withTestDb(async () => {
        const { lcnCourse } = await seed()
        const { res } = await review(lcnCourse.id, 'a@gmail.com', testEnv)
        expect(res.status).toBe(201)
      })
    })
  })

  describe('getDegreeReviewerDomains', () => {
    it('lists the primary first, then the partners on the site, with the union of their domains', async () => {
      await withTestDb(async () => {
        const { lcn, fmul, fful } = await seed()
        const result = await getDegreeReviewerDomains(lcn.id)
        expect(result?.faculties.map((f) => f.id)).toEqual([fmul.id, fful.id])
        expect(result?.emailSuffixes).toEqual([
          'campus.ul.pt',
          'edu.ff.ulisboa.pt'
        ])
      })
    })

    it('lists each school once and each domain once (shared domains, a stray row on the primary)', async () => {
      await withTestDb(async () => {
        const { eg, flul, fcul, fpul, fdul } = await seed()
        const result = await getDegreeReviewerDomains(eg.id)
        expect(result?.faculties[0].id).toBe(flul.id)
        expect(result?.faculties.map((f) => f.id).sort()).toEqual(
          [flul.id, fcul.id, fpul.id, fdul.id].sort()
        )
        const suffixes = result?.emailSuffixes ?? []
        expect(new Set(suffixes).size).toBe(suffixes.length)
        expect(suffixes.sort()).toEqual(
          [
            'alunos.fc.ul.pt',
            'campus.ul.pt',
            'edu.letras.ulisboa.pt',
            'edu.psicologia.ulisboa.pt'
          ].sort()
        )
      })
    })

    it('is just the primary for a degree that is not joint', async () => {
      await withTestDb(async () => {
        const { micf, fful } = await seed()
        const result = await getDegreeReviewerDomains(micf.id)
        expect(result?.faculties.map((f) => f.id)).toEqual([fful.id])
        expect(result?.emailSuffixes).toEqual(['edu.ff.ulisboa.pt'])
      })
    })

    it('is null for a degree with no primary faculty', async () => {
      await withTestDb(async () => {
        const fmul = await faculty('FMUL', ['campus.ul.pt'])
        const orphan = await createDegree(fmul.id, { slug: 'orphan' })
        await getTestDb()
          .update(degrees)
          .set({ facultyId: null })
          .where(eq(degrees.id, orphan.id))
        expect(await getDegreeReviewerDomains(orphan.id)).toBeNull()
      })
    })
  })
})
