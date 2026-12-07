import { courseStats } from '@uni-feedback/db/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createApprovedFeedback,
  createCourse,
  createDegree,
  createFaculty,
  createIdenticalRelationship,
  initCourseStats
} from '../../../test/helpers'
import { cleanAllTables, getTestDb, withTestDb } from '../../../test/setup'
import { ChatRetrievalService } from '../chatRetrievalService'

/**
 * False-negative tests.
 *
 * The Phase 0 spike produced the same bug three times in three forms: a search
 * that found nothing for an entity we actually hold. Every time, the chat told a
 * student "we don't have that", which is indistinguishable from an honest answer
 * and sends them away.
 *
 *   run 1: "LEIC-A" against a stored "LEIC"          -> nothing
 *   run 1: faculty "FCT" against a stored "Nova FCT" -> nothing (491 reviews)
 *   run 5: faculty "FCT NOVA", same row, words swapped -> nothing again
 *
 * A wrong answer gets reported. A confident empty one does not. So this file is
 * table-driven over the variants students actually type, and any new variant that
 * turns up in the logs gets a row here rather than a one-off fix.
 */
describe('ChatRetrievalService: entity resolution must not report false negatives', () => {
  let service: ChatRetrievalService

  beforeEach(async () => {
    await cleanAllTables()
    service = new ChatRetrievalService()
  })

  /** A small slice of the real shape: two faculties, their degrees and courses. */
  async function seed() {
    const ist = await createFaculty({
      name: 'Instituto Superior Técnico',
      shortName: 'IST',
      slug: 'ist'
    })
    const fct = await createFaculty({
      name: 'Faculdade de Ciências e Tecnologia',
      shortName: 'Nova FCT',
      slug: 'nova-fct'
    })

    const leic = await createDegree(ist.id, {
      name: 'Licenciatura em Engenharia Informática e de Computadores',
      acronym: 'LEIC',
      slug: 'leic'
    })
    const lei = await createDegree(fct.id, {
      name: 'Licenciatura em Engenharia Informática',
      acronym: 'LEI',
      slug: 'lei'
    })

    const ams = await createCourse(leic.id, {
      name: 'Análise e Modelação de Sistemas',
      acronym: 'AMS'
    })
    await initCourseStats(ams.id)
    const fisica = await createCourse(leic.id, {
      name: 'Física I',
      acronym: 'F-I'
    })
    await initCourseStats(fisica.id)
    const progFct = await createCourse(lei.id, {
      name: 'Introdução à Programação',
      acronym: 'IP'
    })
    await initCourseStats(progFct.id)

    return { ist, fct, leic, lei, ams, fisica, progFct }
  }

  describe('faculty names, however the student writes them', () => {
    // The stored short name is "Nova FCT". Students write all of these.
    const facultyVariants = [
      'FCT',
      'FCT NOVA',
      'Nova FCT',
      'nova fct',
      'fct nova',
      'Ciências e Tecnologia',
      'ciencias e tecnologia' // no accents
    ]

    for (const variant of facultyVariants) {
      it(`resolves a degree at Nova FCT when the faculty is written "${variant}"`, async () => {
        await withTestDb(async () => {
          await seed()
          const result = await service.searchDegrees({
            query: 'Engenharia Informática',
            facultyName: variant
          })
          expect(result.resultCount).toBeGreaterThan(0)
          expect(result.degrees.map((d) => d.acronym)).toContain('LEI')
        })
      })
    }

    const istVariants = ['IST', 'ist', 'Técnico', 'tecnico', 'Superior Técnico']

    for (const variant of istVariants) {
      it(`resolves an IST course when the faculty is written "${variant}"`, async () => {
        await withTestDb(async () => {
          await seed()
          const result = await service.searchCourses({
            query: 'AMS',
            facultyName: variant
          })
          expect(result.resultCount).toBeGreaterThan(0)
          expect(result.courses[0].acronym).toBe('AMS')
        })
      })
    }

    it('does not match a faculty the student did not ask for', async () => {
      await withTestDb(async () => {
        await seed()
        const result = await service.searchCourses({
          query: 'AMS',
          facultyName: 'Nova FCT'
        })
        expect(result.resultCount).toBe(0)
      })
    })
  })

  describe('degree acronyms with suffixes we do not store', () => {
    // We store "LEIC". Students write the branch they are in.
    const degreeVariants = ['LEIC', 'LEIC-A', 'LEIC-T', 'leic-a']

    for (const variant of degreeVariants) {
      it(`resolves LEIC from "${variant}"`, async () => {
        await withTestDb(async () => {
          await seed()
          const result = await service.searchDegrees({ query: variant })
          expect(result.resultCount).toBeGreaterThan(0)
          expect(result.degrees[0].acronym).toBe('LEIC')
        })
      })
    }

    it('flags a relaxed match so the caller can hedge', async () => {
      await withTestDb(async () => {
        await seed()
        const exact = await service.searchDegrees({ query: 'LEIC' })
        expect(exact.matchMode).toBe('exact')

        // "LEIC-A" is not what we store, so the answer is an approximation and
        // the model must be told, or it presents a guess as a hit.
        const relaxed = await service.searchDegrees({ query: 'LEIC-A' })
        expect(relaxed.matchMode).toBe('relaxed')
        expect(relaxed.matchedTerm).toBe('LEIC')
      })
    })
  })

  describe('course names', () => {
    it('resolves an accented name typed without accents', async () => {
      await withTestDb(async () => {
        await seed()
        const result = await service.searchCourses({ query: 'Analise' })
        expect(result.courses.map((c) => c.acronym)).toContain('AMS')
      })
    })

    it('resolves a partial name', async () => {
      await withTestDb(async () => {
        await seed()
        const result = await service.searchCourses({ query: 'Modelação' })
        expect(result.courses.map((c) => c.acronym)).toContain('AMS')
      })
    })

    it('recovers a typo through trigram similarity', async () => {
      await withTestDb(async () => {
        await seed()
        // Neither substring nor token relaxation reaches this; only similarity does.
        const result = await service.searchCourses({ query: 'Fisica' })
        expect(result.resultCount).toBeGreaterThan(0)
        expect(result.courses.map((c) => c.acronym)).toContain('F-I')
      })
    })

    it('reports an honest zero for something we genuinely do not have', async () => {
      await withTestDb(async () => {
        await seed()
        const result = await service.searchCourses({
          query: 'Direito Constitucional'
        })
        expect(result.resultCount).toBe(0)
      })
    })
  })

  describe('identical courses are one course, not several', () => {
    it('collapses an identical set into a single result', async () => {
      await withTestDb(async () => {
        const { ist } = await seed()
        const bm = await createDegree(ist.id, {
          name: "Bachelor's in Management",
          acronym: 'BM',
          slug: 'bm'
        })
        const be = await createDegree(ist.id, {
          name: "Bachelor's in Economics",
          acronym: 'BE',
          slug: 'be'
        })
        const statsBm = await createCourse(bm.id, {
          name: 'Statistics for Economics and Management',
          acronym: 'SEM'
        })
        const statsBe = await createCourse(be.id, {
          name: 'Statistics for Economics and Management',
          acronym: 'SEM'
        })
        await initCourseStats(statsBm.id)
        await initCourseStats(statsBe.id)
        await createIdenticalRelationship(statsBm.id, statsBe.id)

        const result = await service.searchCourses({ query: 'Statistics' })

        // One course that two degrees share, not two courses.
        expect(result.resultCount).toBe(1)
        expect(result.courses[0].alsoInDegrees).toHaveLength(1)
      })
    })
  })

  describe('workload is reported on a scale that runs backwards', () => {
    it('labels a low workload number as heavy', async () => {
      await withTestDb(async () => {
        const { ams } = await seed()
        const service = new ChatRetrievalService()
        // 1 = very heavy, 5 = very light. A caller reading the raw number would
        // call this "light" and give the student the opposite of the truth.
        const course = await service.getCourse(ams.id)
        expect(course).not.toBeNull()
        expect(course?.workloadLabel).toBeNull() // no reviews yet

        const { workloadLabel } = await import('../chatRetrievalService')
        expect(workloadLabel(1)).toBe('very heavy')
        expect(workloadLabel(2)).toBe('heavy')
        expect(workloadLabel(5)).toBe('very light')
      })
    })

    // 2026-12-07: a Portuguese answer wrote "heavy", read off the tool result.
    it('labels workload in the answer language', async () => {
      const { workloadLabel } = await import('../chatRetrievalService')
      expect(workloadLabel(1, 'pt')).toBe('muito pesada')
      expect(workloadLabel(2, 'pt')).toBe('pesada')
      expect(workloadLabel(3, 'pt')).toBe('moderada')
      expect(workloadLabel(4, 'pt')).toBe('leve')
      expect(workloadLabel(5, 'pt')).toBe('muito leve')
      expect(workloadLabel(1.4, 'en')).toBe('very heavy')
      expect(workloadLabel(null, 'pt')).toBeNull()
    })

    // Production, 2026-10-27 (chat 23): get_course returned 3.5 next to its
    // label, the student described the scale the wrong way round, and the model
    // answered "3,5/5" on the student's scale. Any 1-5 is ambiguous, so the
    // model only ever sees the label.
    it('never hands the model a workload number, only the label', async () => {
      await withTestDb(async () => {
        const { leic, ams } = await seed()
        await createApprovedFeedback(ams.id, {
          workloadRating: 1,
          comment: 'Muito trabalho.'
        })
        await getTestDb()
          .update(courseStats)
          .set({ averageWorkload: 1.4, totalFeedbackCount: 1 })
          .where(eq(courseStats.courseId, ams.id))

        const course = await service.getCourse(ams.id, 'en')
        expect(course?.workloadLabel).toBe('very heavy')
        const reviewsEn = await service.getCourseReviews(
          { courseId: ams.id },
          'en'
        )
        expect(JSON.stringify(reviewsEn)).toContain('very heavy')

        // Portuguese is the default, the site's own labels.
        const outputs = {
          search: await service.searchCourses({ query: 'AMS' }),
          ranked: await service.searchCourses({ sort: 'heaviest_workload' }),
          course,
          reviews: await service.getCourseReviews({ courseId: ams.id }),
          degree: await service.getDegree({ degreeId: leic.id }),
          groups: await service.getCourseGroups({ degreeId: leic.id })
        }
        const json = JSON.stringify(outputs)
        expect(json).toContain('muito pesada')
        expect(json).not.toMatch(/averageWorkload|workloadRating/)
      })
    })
  })

  describe('ECTS and degree level filters', () => {
    // Production, 2026-09-20: asked for 3 ECTS master's courses near control
    // and navigation, the model read a handful of degree plans and said there
    // were none. A dozen existed. These filters let one call enumerate them.
    it('finds a 3 ECTS master course, stored as either a master or an integrated master', async () => {
      await withTestDb(async () => {
        const { ist, leic } = await seed()
        const memec = await createDegree(ist.id, {
          name: 'Mestrado em Engenharia Mecânica',
          acronym: 'MEMec',
          slug: 'memec',
          type: 'master'
        })
        const mint = await createDegree(ist.id, {
          name: 'Mestrado Integrado em Arquitetura',
          acronym: 'MA',
          slug: 'ma',
          type: 'integrated_master'
        })
        const cnl = await createCourse(memec.id, {
          name: 'Controlo Não Linear',
          acronym: 'CNL',
          ects: 3
        })
        await initCourseStats(cnl.id)
        const estatica = await createCourse(mint.id, {
          name: 'Estática',
          acronym: 'Est',
          ects: 3
        })
        await initCourseStats(estatica.id)
        const sixEcts = await createCourse(memec.id, {
          name: 'Sistemas de Navegação',
          acronym: 'SN',
          ects: 6
        })
        await initCourseStats(sixEcts.id)
        const bachelorThree = await createCourse(leic.id, {
          name: 'Gestão',
          acronym: 'G',
          ects: 3
        })
        await initCourseStats(bachelorThree.id)

        const result = await service.searchCourses({
          facultyName: 'IST',
          ects: 3,
          degreeLevel: 'master',
          limit: 50
        })
        expect(result.courses.map((c) => c.name).sort()).toEqual([
          'Controlo Não Linear',
          'Estática'
        ])
      })
    })
  })

  describe('workload sorts', () => {
    // Both sorts were a SQL syntax error from launch until 2026-09-23, so
    // "cadeiras mais difíceis" never got a ranked list.
    it('ranks heaviest first and lightest first, with unrated courses last', async () => {
      await withTestDb(async () => {
        const { ams, fisica, progFct } = await seed()
        const db = getTestDb()
        await db
          .update(courseStats)
          .set({ averageWorkload: 1.5, totalFeedbackCount: 3 })
          .where(eq(courseStats.courseId, fisica.id))
        await db
          .update(courseStats)
          .set({ averageWorkload: 4.5, totalFeedbackCount: 3 })
          .where(eq(courseStats.courseId, ams.id))

        const heaviest = await service.searchCourses({
          sort: 'heaviest_workload'
        })
        expect(heaviest.courses.map((c) => c.courseId)).toEqual([
          fisica.id,
          ams.id,
          progFct.id
        ])

        const lightest = await service.searchCourses({
          sort: 'lightest_workload'
        })
        expect(lightest.courses.map((c) => c.courseId)).toEqual([
          ams.id,
          fisica.id,
          progFct.id
        ])
      })
    })
  })

  describe('reviews filtered by school year', () => {
    // A student rep asked for "only 2025/2026 feedback" on ten courses. With no
    // filter, the model counted a mixed page itself and got it wrong both ways.
    it('returns only that year, with counts for every year and a labelled year', async () => {
      await withTestDb(async () => {
        const { ams } = await seed()
        await createApprovedFeedback(ams.id, {
          schoolYear: 2025,
          comment: 'Projeto bom'
        })
        await createApprovedFeedback(ams.id, { schoolYear: 2025 })
        await createApprovedFeedback(ams.id, {
          schoolYear: 2024,
          comment: 'Exame difícil'
        })

        const result = await service.getCourseReviews({
          courseId: ams.id,
          schoolYear: 2025
        })
        expect(result.schoolYear).toBe('2025/2026')
        expect(result.reviews.map((r) => r.comment)).toEqual(['Projeto bom'])
        expect(result.reviews[0].schoolYear).toBe('2025/2026')
        expect(result.reviewsBySchoolYear).toEqual([
          { schoolYear: '2025/2026', reviews: 2, withComment: 1 },
          { schoolYear: '2024/2025', reviews: 1, withComment: 1 }
        ])
      })
    })

    it('still reports which years have reviews when the filtered year has none', async () => {
      await withTestDb(async () => {
        const { ams } = await seed()
        await createApprovedFeedback(ams.id, {
          schoolYear: 2024,
          comment: 'Exame difícil'
        })

        const result = await service.getCourseReviews({
          courseId: ams.id,
          schoolYear: 2025
        })
        expect(result.returned).toBe(0)
        expect(result.reviewsBySchoolYear).toEqual([
          { schoolYear: '2024/2025', reviews: 1, withComment: 1 }
        ])
      })
    })
  })

  describe('English names', () => {
    // Production, 2026-11: "Economics of Health and Health Care" is the exact
    // name_en of Nova SBE's "Economia da Saúde", and the chat said no such
    // course exists. Nova SBE and many masters are taught in English.
    async function seedSbe() {
      const sbe = await createFaculty({
        name: 'Nova School of Business and Economics',
        nameEn: 'Nova School of Business and Economics',
        shortName: 'Nova SBE',
        slug: 'nova-sbe'
      })
      const fdul = await createFaculty({
        name: 'Faculdade de Direito da Universidade de Lisboa',
        nameEn: 'University of Lisbon School of Law',
        shortName: 'FDUL',
        slug: 'fdul'
      })
      const economics = await createDegree(sbe.id, {
        name: 'Licenciatura em Economia',
        nameEn: 'Bachelor in Economics',
        acronym: 'BE',
        slug: 'be'
      })
      const direito = await createDegree(fdul.id, {
        name: 'Licenciatura em Direito',
        nameEn: 'Bachelor in Law',
        acronym: 'LD',
        slug: 'ld'
      })
      const health = await createCourse(economics.id, {
        name: 'Economia da Saúde',
        nameEn: 'Economics of Health and Health Care',
        acronym: 'EHHC'
      })
      await initCourseStats(health.id)
      const romano = await createCourse(direito.id, {
        name: 'Direito Romano',
        nameEn: 'Roman Law',
        acronym: 'DR'
      })
      await initCourseStats(romano.id)
      return { sbe, economics, health, romano }
    }

    it('finds a course by its exact English name, and says which name matched', async () => {
      await withTestDb(async () => {
        const { health } = await seedSbe()
        const result = await service.searchCourses({
          query: 'Economics of Health and Health Care'
        })
        expect(result).toMatchObject({ matchMode: 'exact' })
        expect(result.courses.map((c) => c.courseId)).toEqual([health.id])
        expect(result.courses[0]).toMatchObject({
          name: 'Economia da Saúde',
          nameEn: 'Economics of Health and Health Care'
        })
      })
    })

    it('finds a course by part of its English name, in any case', async () => {
      await withTestDb(async () => {
        const { health } = await seedSbe()
        const result = await service.searchCourses({ query: 'health care' })
        expect(result.courses.map((c) => c.courseId)).toContain(health.id)
      })
    })

    it('finds a course by a misspelt English name in the fuzzy pass', async () => {
      await withTestDb(async () => {
        const { health } = await seedSbe()
        const result = await service.searchCourses({
          query: 'Economics of Helth and Helth Care'
        })
        expect(result).not.toMatchObject({ matchMode: 'exact' })
        expect(result.courses.map((c) => c.courseId)).toContain(health.id)
      })
    })

    // Production, 2026-12-05 (chats 42-44): English answers named courses in
    // Portuguese because only English-name hits carried nameEn. Every result
    // carries it now, so the answer can name things in its own language.
    it('carries nameEn and degreeNameEn even when the Portuguese name matched', async () => {
      await withTestDb(async () => {
        await seedSbe()
        const result = await service.searchCourses({ query: 'Economia da' })
        expect(result.resultCount).toBe(1)
        expect(result.courses[0]).toMatchObject({
          name: 'Economia da Saúde',
          nameEn: 'Economics of Health and Health Care',
          degreeNameEn: 'Bachelor in Economics'
        })
      })
    })

    it('leaves nameEn out when it is missing or the same as the name', async () => {
      await withTestDb(async () => {
        const sbe = await createFaculty({
          name: 'Nova School of Business and Economics',
          nameEn: 'Nova School of Business and Economics',
          shortName: 'Nova SBE',
          slug: 'nova-sbe'
        })
        const ms = await createDegree(sbe.id, {
          name: 'Master in Finance',
          nameEn: 'Master in Finance',
          acronym: 'MF',
          slug: 'mf'
        })
        const same = await createCourse(ms.id, {
          name: 'Corporate Finance',
          nameEn: 'Corporate Finance',
          acronym: 'CF'
        })
        await initCourseStats(same.id)
        const result = await service.searchCourses({ query: 'Corporate' })
        expect(result.courses[0]).not.toHaveProperty('nameEn')
        expect(result.courses[0]).not.toHaveProperty('degreeNameEn')
        const faculties = await service.listFaculties()
        expect(faculties[0]).not.toHaveProperty('nameEn')
      })
    })

    it('carries English names through the degree curriculum and course groups', async () => {
      await withTestDb(async () => {
        const { economics } = await seedSbe()
        const degree = await service.getDegree({ degreeId: economics.id })
        expect(degree).toMatchObject({ nameEn: 'Bachelor in Economics' })
        expect(degree?.curriculum[0]).toMatchObject({
          nameEn: 'Economics of Health and Health Care'
        })
      })
    })

    it('finds a degree by its English name', async () => {
      await withTestDb(async () => {
        const { economics } = await seedSbe()
        const result = await service.searchDegrees({
          query: 'Bachelor in Economics'
        })
        expect(result.matchMode).toBe('exact')
        expect(result.degrees.map((d) => d.degreeId)).toEqual([economics.id])
        expect(result.degrees[0]).toMatchObject({
          name: 'Licenciatura em Economia',
          nameEn: 'Bachelor in Economics'
        })
      })
    })

    it('matches a faculty by its English name', async () => {
      await withTestDb(async () => {
        const { romano } = await seedSbe()
        const result = await service.searchCourses({
          query: 'Roman Law',
          facultyName: 'School of Law'
        })
        expect(result.courses.map((c) => c.courseId)).toEqual([romano.id])
      })
    })

    describe('page links in the answer language', () => {
      it('links to Portuguese pages by default', async () => {
        await withTestDb(async () => {
          const { health, economics } = await seedSbe()
          const courses = await service.searchCourses({ query: 'Economia' })
          expect(courses.courses[0].pageUrl).toBe(
            `https://uni-feedback.com/cadeiras/${health.id}`
          )
          const degree = await service.getDegree({ degreeId: economics.id })
          expect(degree?.pageUrl).toBe('https://uni-feedback.com/nova-sbe/be')
        })
      })

      it('links every entity to its English page for an English answer', async () => {
        await withTestDb(async () => {
          const { health, economics } = await seedSbe()
          const en = 'https://uni-feedback.com/en'

          const search = await service.searchCourses(
            { queries: ['Economia', 'health'] },
            'en'
          )
          expect(search.courses[0].pageUrl).toBe(`${en}/courses/${health.id}`)
          const single = await service.searchCourses({ query: 'EHHC' }, 'en')
          expect(single.courses[0].pageUrl).toBe(`${en}/courses/${health.id}`)

          const course = await service.getCourse(health.id, 'en')
          expect(course?.pageUrl).toBe(`${en}/courses/${health.id}`)

          const degree = await service.getDegree(
            { degreeId: economics.id },
            'en'
          )
          expect(degree?.pageUrl).toBe(`${en}/nova-sbe/be`)
          expect(degree?.curriculum[0].pageUrl).toBe(
            `${en}/courses/${health.id}`
          )

          const degrees = await service.searchDegrees(
            { query: 'Economia' },
            'en'
          )
          expect(degrees.degrees[0].pageUrl).toBe(`${en}/nova-sbe/be`)

          const groups = await service.getCourseGroups(
            { degreeId: economics.id },
            'en'
          )
          expect(groups?.pageUrl).toBe(`${en}/nova-sbe/be`)

          const faculties = await service.listFaculties('en')
          expect(faculties.map((f) => f.pageUrl)).toContain(`${en}/nova-sbe`)
        })
      })
    })

    it('returns the English name with the full course record', async () => {
      await withTestDb(async () => {
        const { health } = await seedSbe()
        const course = await service.getCourse(health.id)
        expect(course?.nameEn).toBe('Economics of Health and Health Care')
      })
    })
  })
})
