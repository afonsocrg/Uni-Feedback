import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { database } from '../context'
import {
  degrees,
  degreesInstitutions,
  faculties,
  institutions,
  universities
} from '../schema'

/**
 * Joint degrees (migration 0069, skill `joint-degrees`): a degree is taught at
 * its primary faculty (`degrees.faculty_id`) and at every PARTNER school in
 * `mtm_degrees__institutions`. A partner is on the site when its institution is
 * one of our faculties (`institutions.faculty_id`). Every student-facing "degrees of
 * faculty X" read goes through {@link degreeTaughtAt}, never through
 * `degrees.faculty_id` alone.
 */

/**
 * SQL condition, true when the degree in `degreeId` (default: `degrees.id` in
 * scope) is taught at `facultyId`: its primary faculty, or a partner. Use in
 * `where` clauses of degree, course and stats queries.
 */
export function degreeTaughtAt(
  facultyId: number | SQL,
  degreeId: SQL = sql`${degrees.id}`,
  degreeFacultyId: SQL = sql`${degrees.facultyId}`
): SQL {
  return sql`(${degreeFacultyId} = ${facultyId} OR EXISTS (
    SELECT 1 FROM ${degreesInstitutions} m
    JOIN ${institutions} pi ON pi.id = m.institution_id
    WHERE m.degree_id = ${degreeId} AND pi.faculty_id = ${facultyId}
  ))`
}

/**
 * {@link degreeTaughtAt} for raw SQL that aliases `degrees` (`FROM degrees d`):
 * `WHERE ${degreeAliasTaughtAt(facultyId)}`. The alias is a code constant.
 */
export function degreeAliasTaughtAt(
  facultyId: number | SQL,
  alias: 'd' | 'deg' = 'd'
): SQL {
  return degreeTaughtAt(
    facultyId,
    sql.raw(`${alias}.id`),
    sql.raw(`${alias}.faculty_id`)
  )
}

/**
 * SQL condition, true when the degree is taught at a faculty of
 * `universityId`, as primary or partner. University pages and totals use it, so
 * a joint degree of two faculties of one university counts once.
 */
export function degreeTaughtAtUniversity(
  universityId: number | SQL,
  degreeId: SQL = sql`${degrees.id}`,
  degreeFacultyId: SQL = sql`${degrees.facultyId}`
): SQL {
  return sql`(EXISTS (
    SELECT 1 FROM ${faculties} ff
    WHERE ff.id = ${degreeFacultyId} AND ff.university_id = ${universityId}
  ) OR EXISTS (
    SELECT 1 FROM ${degreesInstitutions} m
    JOIN ${institutions} pi ON pi.id = m.institution_id
    JOIN ${faculties} pf ON pf.id = pi.faculty_id
    WHERE m.degree_id = ${degreeId} AND pf.university_id = ${universityId}
  ))`
}

/**
 * Every (faculty_id, degree_id) pair where the faculty teaches the degree: one
 * row for the primary, one per partner on the site. Use it in FROM to group
 * per faculty (`JOIN ${facultyDegrees} fd ON fd.degree_id = d.id`); count
 * DISTINCT degrees, courses or reviews when totalling across faculties.
 */
export const facultyDegrees: SQL = sql`(
  SELECT d0.faculty_id, d0.id AS degree_id FROM ${degrees} d0
  UNION
  SELECT pi.faculty_id, m.degree_id FROM ${degreesInstitutions} m
  JOIN ${institutions} pi ON pi.id = m.institution_id
  WHERE pi.faculty_id IS NOT NULL
)`

/** The ids of the faculties on the site that teach a degree: primary first, then partners. */
export async function facultyIdsTeachingDegree(
  degreeId: number
): Promise<number[]> {
  const db = database()
  const [degree] = await db
    .select({ facultyId: degrees.facultyId })
    .from(degrees)
    .where(eq(degrees.id, degreeId))
    .limit(1)
  if (!degree) return []
  const partners = await db
    .select({ facultyId: faculties.id })
    .from(degreesInstitutions)
    .innerJoin(
      institutions,
      eq(institutions.id, degreesInstitutions.institutionId)
    )
    .innerJoin(faculties, eq(faculties.id, institutions.facultyId))
    .where(eq(degreesInstitutions.degreeId, degreeId))
    .orderBy(asc(faculties.id))
  const ids = degree.facultyId === null ? [] : [degree.facultyId]
  for (const p of partners)
    if (!ids.includes(p.facultyId)) ids.push(p.facultyId)
  return ids
}

/** A school that teaches a joint degree, as its page shows it. */
export interface DegreeSchool {
  /** On the site: the faculty, whose page for the degree can be linked. */
  faculty: {
    id: number
    slug: string | null
    name: string
    nameEn: string | null
    shortName: string
    logo: string | null
  } | null
  /** The registry's name for the school (used when `faculty` is null). */
  name: string
  universityName: string | null
  /** Where to send the reader for a school we don't cover: its site, else the registry page. */
  externalUrl: string | null
  isPrimary: boolean
}

/**
 * Every school that teaches the degree, primary first, then the partners on the
 * site, then those we don't cover (by name). Empty partner list = not a joint
 * degree. Batched over `degreeIds` for listings.
 */
export async function getDegreeSchools(
  degreeIds: number[]
): Promise<Map<number, DegreeSchool[]>> {
  const out = new Map<number, DegreeSchool[]>()
  if (degreeIds.length === 0) return out
  const db = database()

  const partners = await db
    .select({
      degreeId: degreesInstitutions.degreeId,
      institutionName: institutions.name,
      universityName: institutions.universityName,
      url: institutions.url,
      sourceUrl: institutions.sourceUrl,
      facultyId: faculties.id,
      facultySlug: faculties.slug,
      facultyName: faculties.name,
      facultyNameEn: faculties.nameEn,
      facultyShortName: faculties.shortName,
      facultyLogo: faculties.logo
    })
    .from(degreesInstitutions)
    .innerJoin(
      institutions,
      eq(institutions.id, degreesInstitutions.institutionId)
    )
    .leftJoin(faculties, eq(faculties.id, institutions.facultyId))
    .where(inArray(degreesInstitutions.degreeId, degreeIds))
    .orderBy(asc(institutions.name))
  if (partners.length === 0) return out

  const jointIds = [...new Set(partners.map((p) => p.degreeId))]
  const primaries = await db
    .select({
      degreeId: degrees.id,
      facultyId: faculties.id,
      facultySlug: faculties.slug,
      facultyName: faculties.name,
      facultyNameEn: faculties.nameEn,
      facultyShortName: faculties.shortName,
      facultyLogo: faculties.logo,
      universityName: universities.name
    })
    .from(degrees)
    .innerJoin(faculties, eq(faculties.id, degrees.facultyId))
    .leftJoin(universities, eq(universities.id, faculties.universityId))
    .where(inArray(degrees.id, jointIds))

  for (const p of primaries) {
    out.set(p.degreeId, [
      {
        faculty: {
          id: p.facultyId,
          slug: p.facultySlug,
          name: p.facultyName,
          nameEn: p.facultyNameEn,
          shortName: p.facultyShortName,
          logo: p.facultyLogo
        },
        name: p.facultyName,
        universityName: p.universityName,
        externalUrl: null,
        isPrimary: true
      }
    ])
  }
  // On the site first, then the rest; both by name
  const sorted = [...partners].sort(
    (a, b) => Number(a.facultyId === null) - Number(b.facultyId === null)
  )
  for (const p of sorted) {
    const list = out.get(p.degreeId)
    if (!list) continue // a degree with no primary faculty: nothing to anchor it
    if (p.facultyId !== null && list.some((s) => s.faculty?.id === p.facultyId))
      continue
    list.push({
      faculty:
        p.facultyId === null
          ? null
          : {
              id: p.facultyId,
              slug: p.facultySlug,
              name: p.facultyName as string,
              nameEn: p.facultyNameEn,
              shortName: p.facultyShortName as string,
              logo: p.facultyLogo
            },
      name: p.institutionName,
      universityName: p.universityName,
      externalUrl: p.facultyId === null ? (p.url ?? p.sourceUrl) : null,
      isPrimary: false
    })
  }
  return out
}

/** A degree by slug as seen from `facultyId`: its own degree first, else one it partners on. */
export async function findDegreeTaughtAt(
  facultyId: number,
  degreeSlug: string
) {
  const db = database()
  const [row] = await db
    .select()
    .from(degrees)
    .where(and(eq(degrees.slug, degreeSlug), degreeTaughtAt(facultyId)))
    // The faculty's own degree wins over a partner's with the same slug
    .orderBy(sql`(${degrees.facultyId} = ${facultyId}) DESC`, asc(degrees.id))
    .limit(1)
  return row ?? null
}
