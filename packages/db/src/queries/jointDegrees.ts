import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { database } from '../context'
import {
  degrees,
  degreesPartnerUnits,
  faculties,
  facultyDegreesView,
  partnerFacultyId,
  simgesUnits,
  universities
} from '../schema'

/**
 * Joint degrees (migration 0070, skill `joint-degrees`): a degree is taught at
 * its primary faculty (`degrees.faculty_id`) and at every PARTNER school in
 * `mtm_degrees__partner_units`. A partner is on the site when its unit is
 * one of our faculties (`simges_units.faculty_id`, or the row's own `faculty_id`
 * for a unit that stands for several, ISCTE's). Every student-facing "degrees of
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
  // Same rule as the faculty_degrees view's partner branch (keep them in step);
  // aliases prefixed so a caller's raw SQL can't bind to them by accident
  return sql`(${degreeFacultyId} = ${facultyId} OR EXISTS (
    SELECT 1 FROM ${degreesPartnerUnits} jd_m
    JOIN ${simgesUnits} jd_i ON jd_i.id = jd_m.simges_unit_id
    WHERE jd_m.degree_id = ${degreeId}
      AND coalesce(jd_m.faculty_id, jd_i.faculty_id) = ${facultyId}
      AND coalesce(jd_m.faculty_id, jd_i.faculty_id) <> ${degreeFacultyId}
  ))`
}

/**
 * {@link degreeTaughtAt} for raw SQL that aliases `degrees` (`FROM degrees d`):
 * `WHERE ${degreeAliasTaughtAt(facultyId)}`.
 */
export function degreeAliasTaughtAt(facultyId: number | SQL): SQL {
  return degreeTaughtAt(facultyId, sql.raw('d.id'), sql.raw('d.faculty_id'))
}

/**
 * Every (faculty_id, degree_id) pair where the faculty teaches the degree: one
 * row for the primary, one per partner on the site. Use it in FROM to group
 * per faculty (`JOIN ${facultyDegrees} fd ON fd.degree_id = d.id`); count
 * DISTINCT degrees, courses or reviews when totalling across faculties.
 */
export const facultyDegrees: SQL = sql`${facultyDegreesView}`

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
  /** The partner's `simges_units.id`; null for the primary */
  simgesUnitId: number | null
  /** The registry's name for the school (used when `faculty` is null). */
  name: string
  universityName: string | null
  /** Where to send the reader for a school we don't cover: its site, else the registry page. */
  externalUrl: string | null
  isPrimary: boolean
}

/**
 * Every school that teaches the degree, primary first, then the partners on the
 * site, then those we don't cover (by name). Only degrees with at least one
 * partner get an entry; a missing key means not joint. Batched over
 * `degreeIds` for listings.
 */
export async function getDegreeSchools(
  degreeIds: number[]
): Promise<Map<number, DegreeSchool[]>> {
  const out = new Map<number, DegreeSchool[]>()
  if (degreeIds.length === 0) return out
  const db = database()

  const partners = await db
    .select({
      degreeId: degreesPartnerUnits.degreeId,
      simgesUnitId: simgesUnits.id,
      unitName: simgesUnits.name,
      universityName: simgesUnits.universityName,
      url: simgesUnits.url,
      sourceUrl: simgesUnits.sourceUrl,
      facultyId: faculties.id,
      facultySlug: faculties.slug,
      facultyName: faculties.name,
      facultyNameEn: faculties.nameEn,
      facultyShortName: faculties.shortName,
      facultyLogo: faculties.logo
    })
    .from(degreesPartnerUnits)
    .innerJoin(
      simgesUnits,
      eq(simgesUnits.id, degreesPartnerUnits.simgesUnitId)
    )
    .leftJoin(faculties, eq(faculties.id, partnerFacultyId))
    .where(inArray(degreesPartnerUnits.degreeId, degreeIds))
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
        simgesUnitId: null,
        name: p.facultyName,
        universityName: p.universityName,
        externalUrl: null,
        isPrimary: true
      }
    ])
  }
  // On the site first, by the short name the note shows; then the rest, by
  // registry name
  const shown = (p: (typeof partners)[number]) =>
    p.facultyShortName ?? p.unitName
  const sorted = [...partners].sort(
    (a, b) =>
      Number(a.facultyId === null) - Number(b.facultyId === null) ||
      shown(a).localeCompare(shown(b), 'pt')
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
      simgesUnitId: p.simgesUnitId,
      name: p.unitName,
      universityName: p.universityName,
      externalUrl: p.facultyId === null ? (p.url ?? p.sourceUrl) : null,
      isPrimary: false
    })
  }
  // Partners that were all the primary's own units: not a joint degree
  for (const [id, list] of out) if (list.length < 2) out.delete(id)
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

/** Who may review a degree's courses: the faculties that teach it and their email domains. */
export interface DegreeReviewerDomains {
  /** Every faculty on the site that teaches the degree, the primary first. */
  faculties: { id: number; shortName: string; emailSuffixes: string[] }[]
  /**
   * The email domains accepted for a review (lowercased, deduped), from every
   * faculty above. Empty: no restriction (the primary has no domains set).
   */
  emailSuffixes: string[]
}

/**
 * The email domains that may review a course of `degreeId`. A student of any
 * school that teaches the degree may review it, so a joint degree accepts its
 * partners' domains too (an FFUL student reviews FMUL's LCN). A degree whose
 * primary has no domains set stays open to any email, as before joint degrees.
 * Returns null when the degree has no primary faculty.
 */
export async function getDegreeReviewerDomains(
  degreeId: number
): Promise<DegreeReviewerDomains | null> {
  const rows = await database()
    .select({
      id: faculties.id,
      shortName: faculties.shortName,
      emailSuffixes: faculties.emailSuffixes,
      isPrimary: facultyDegreesView.isPrimary
    })
    .from(facultyDegreesView)
    .innerJoin(faculties, eq(faculties.id, facultyDegreesView.facultyId))
    .where(eq(facultyDegreesView.degreeId, degreeId))
    .orderBy(sql`${facultyDegreesView.isPrimary} DESC`, asc(faculties.id))

  const primary = rows.find((r) => r.isPrimary)
  if (!primary) return null

  const toSuffixes = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.filter((s): s is string => typeof s === 'string' && s !== '')
      : []
  const list = rows.map((r) => ({
    id: r.id,
    shortName: r.shortName,
    emailSuffixes: toSuffixes(r.emailSuffixes)
  }))

  if (list[0].emailSuffixes.length === 0) {
    return { faculties: list, emailSuffixes: [] }
  }
  const emailSuffixes = [
    ...new Set(list.flatMap((f) => f.emailSuffixes.map((s) => s.toLowerCase())))
  ]
  return { faculties: list, emailSuffixes }
}
