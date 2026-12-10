import {
  database,
  findDegreeSlugRedirect,
  findDegreeTaughtAt,
  getDegreeSchools,
  offeringsSubquery,
  schema,
  type DegreeSchool
} from '@uni-feedback/db'
import type { Degree, Faculty } from '@uni-feedback/db/schema'
import { eq, inArray, sql, type SQL } from 'drizzle-orm'
import { redirect } from 'react-router'
import type { Lang } from '~/i18n/config'
import type { CrumbUniversity } from '~/utils/breadcrumbs'
import { detectLang } from '~/utils/i18n-routes'
import { altName, pickName, withLocalizedName } from '~/utils/localizedContent'
import { loadCrumbUniversity } from './crumbUniversity.server'

/**
 * What the degree page and the degree's course browser (`/cadeiras`) both
 * load: the faculty and degree by slug (with the renamed-slug 301), and the
 * degree's courses with their stats, offerings and terms.
 */

type PathFor = (lang: Lang, facultySlug: string, degreeSlug: string) => string

/**
 * The faculty and degree for these slugs. A renamed faculty or degree slug (or
 * both) answers a 301 to the current URL built by `pathFor`, keeping the
 * language and the query string; an unknown one is a 404.
 *
 * Joint degrees (skill `joint-degrees`): the URL's faculty may be a PARTNER
 * school of the degree, not its owner. Then `faculty` is the URL's faculty, the
 * page's context (header, breadcrumbs, links), and `primaryFaculty` the owner:
 * data that hangs off a faculty (academic terms, admissions, fees) and the
 * canonical URL (`canonicalPath`) come from it. For the degree's own faculty both
 * are the same and `canonicalPath` is null.
 */
export async function findDegreeBySlugs(
  request: Request,
  facultySlug: string,
  degreeSlug: string,
  pathFor: PathFor
): Promise<{
  faculty: Faculty
  primaryFaculty: Faculty
  degree: Degree
  university: CrumbUniversity | null
  /** Every school teaching it, primary first; empty for a degree with no partners. */
  schools: DegreeSchool[]
  /** The primary's URL for this page, when the URL's faculty is a partner. */
  canonicalPath: string | null
  /** Reached under a partner faculty's URL, not the primary's */
  isPartnerView: boolean
}> {
  const db = database()

  const redirectIfRenamed = async () => {
    const current = await findDegreeSlugRedirect(facultySlug, degreeSlug)
    if (!current) return
    const { pathname, search } = new URL(request.url)
    throw redirect(
      `${pathFor(detectLang(pathname), current.facultySlug, current.degreeSlug)}${search}`,
      { status: 301 }
    )
  }

  const faculty = await db.query.faculties.findFirst({
    where: (faculties, { eq }) => eq(faculties.slug, facultySlug)
  })
  if (!faculty) {
    await redirectIfRenamed()
    throw new Response('Faculty not found', { status: 404 })
  }

  // The faculty's own degree, else one it teaches as a partner
  const degree = await findDegreeTaughtAt(faculty.id, degreeSlug)
  if (!degree) {
    await redirectIfRenamed()
    throw new Response('Degree not found', { status: 404 })
  }

  const isPartnerView = degree.facultyId !== faculty.id
  // Names in the page's language (content translation, 0058): the degree
  // page, /cadeiras and the sub-pages, with their breadcrumbs and JSON-LD
  const lang = detectLang(new URL(request.url).pathname)
  const [primaryFaculty, schoolsById, university] = await Promise.all([
    isPartnerView
      ? db.query.faculties.findFirst({
          where: (faculties, { eq }) => eq(faculties.id, degree.facultyId ?? -1)
        })
      : faculty,
    getDegreeSchools([degree.id]),
    loadCrumbUniversity(faculty.universityId, lang)
  ])
  if (!primaryFaculty) throw new Response('Degree not found', { status: 404 })
  const schools = schoolsById.get(degree.id) ?? []
  return {
    faculty: withLocalizedName(faculty, lang),
    primaryFaculty: withLocalizedName(primaryFaculty, lang),
    degree: withLocalizedName(degree, lang),
    university,
    schools,
    isPartnerView,
    canonicalPath:
      isPartnerView && primaryFaculty.slug && degree.slug
        ? pathFor(lang, primaryFaculty.slug, degree.slug)
        : null
  }
}

/**
 * Courses with pre-computed stats (course_stats) and offerings, those `where`
 * picks. `name` is in the page's language and `altName` is the other one, so a
 * search for "Chemistry" finds "Química" (content translation, 0058).
 */
async function loadCoursesWithStats(where: SQL | undefined, lang: Lang) {
  const db = database()
  const rows = await db
    .select({
      id: schema.courses.id,
      name: schema.courses.name,
      nameEn: schema.courses.nameEn,
      acronym: schema.courses.acronym,
      url: schema.courses.url,
      offerings: offeringsSubquery(),
      hasMandatoryExam: schema.courses.hasMandatoryExam,
      isMandatory: schema.courses.isMandatory,
      lastTaughtYear: schema.courses.lastTaughtYear,
      averageRating:
        sql<number>`coalesce(${schema.courseStats.averageRating}, 0)`.as(
          'average_rating'
        ),
      averageWorkload:
        sql<number>`coalesce(${schema.courseStats.averageWorkload}, 0)`.as(
          'average_workload'
        ),
      totalFeedbackCount:
        sql<number>`coalesce(${schema.courseStats.totalFeedbackCount}, 0)`.as(
          'total_feedback_count'
        )
    })
    .from(schema.courses)
    .leftJoin(
      schema.courseStats,
      eq(schema.courseStats.courseId, schema.courses.id)
    )
    .where(where)
  return rows.map(({ nameEn, ...row }) => ({
    ...row,
    name: pickName(lang, row.name, nameEn).value,
    altName: altName(lang, row.name, nameEn)
  }))
}

/** The degree's own courses, with stats and offerings */
export function loadDegreeCourses(degreeId: number, lang: Lang) {
  return loadCoursesWithStats(eq(schema.courses.degreeId, degreeId), lang)
}

/**
 * Courses by id, with stats and offerings. The course browser draws a degree's
 * plan, whose courses can belong to another degree of the faculty (a shared
 * HASS option, a Minor's course): their ratings come from here.
 */
export function loadCoursesByIds(ids: number[], lang: Lang) {
  if (ids.length === 0) return Promise.resolve([])
  return loadCoursesWithStats(inArray(schema.courses.id, ids), lang)
}

/**
 * Every term the faculty defines, not just the ones this degree's offerings
 * happen to use. Grouping resolves a period to its parent semester even when no
 * course is offered in that semester directly (LEIC's 3rd year has P1/P2
 * offerings but no S1 one), and the parent's name and ticks exist only here.
 */
export function loadAcademicTerms(facultyId: number) {
  const db = database()
  return db
    .select({
      id: schema.academicTerms.id,
      name: schema.academicTerms.name,
      standardTerm: schema.academicTerms.standardTerm,
      startTick: schema.academicTerms.startTick,
      endTick: schema.academicTerms.endTick,
      parentId: schema.academicTerms.parentId
    })
    .from(schema.academicTerms)
    .where(eq(schema.academicTerms.facultyId, facultyId))
}

/** The degree's course groups, each with the ids of its courses. */
export async function loadCourseGroups(degreeId: number) {
  const db = database()
  const groups = await db
    .select({
      id: schema.courseGroup.id,
      name: schema.courseGroup.name,
      courseIds: sql<string>`(
        SELECT string_agg(course_id::text, ',')
        FROM mtm_course_groups__courses
        WHERE course_group_id = course_groups.id
      )`.as('course_ids')
    })
    .from(schema.courseGroup)
    .where(eq(schema.courseGroup.degreeId, degreeId))
  return groups.map((group) => ({
    ...group,
    courseIds: group.courseIds ? group.courseIds.split(',').map(Number) : []
  }))
}
