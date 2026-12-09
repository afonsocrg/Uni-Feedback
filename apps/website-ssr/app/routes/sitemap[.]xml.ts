import { database, schema } from '@uni-feedback/db'
import { getCurrentSchoolYear } from '@uni-feedback/utils'
import { and, eq, inArray, isNotNull, max, ne, sql } from 'drizzle-orm'
import { FEES_PAGE_MIN_INDEXED } from '~/components/faculty/feesContent'
import { FEE_PAGE_TYPES } from '~/components/faculty/types'
import { isCourseIndexable } from '~/utils/course'
import {
  getDegreeCoursesPath,
  getFacultyAdmissionsPath,
  getFacultyFeesPath,
  getLocalePath,
  getUniversityPath
} from '~/utils/i18n-routes'
import {
  isMostlyFallback,
  pickText,
  pickTextEither,
  type ContentLang,
  type Localized
} from '~/utils/localizedContent'
import { getRequestOrigin } from '~/utils/request'

interface PagePair {
  pt: string
  en: string
  changefreq: string
  priority: number
  /**
   * When the page's content last changed. Omitted rather than guessed: a
   * lastmod that is always "now" teaches crawlers to ignore the field.
   */
  lastmod?: Date | null
  /**
   * False when the EN page is `noindex` because its text is all Portuguese
   * fallback (decision 8): the sitemap then lists only the PT page, with no EN
   * alternate, so it never submits a URL the page itself asks not to index.
   */
  enIndexable?: boolean
}

function renderUrlEntry(
  origin: string,
  pair: PagePair,
  lang: 'pt' | 'en'
): string {
  const loc = `${origin}${pair[lang]}`
  return [
    '  <url>',
    `    <loc>${loc}</loc>`,
    `    <xhtml:link rel="alternate" hreflang="pt" href="${origin}${pair.pt}"/>`,
    ...(pair.enIndexable === false
      ? []
      : [
          `    <xhtml:link rel="alternate" hreflang="en" href="${origin}${pair.en}"/>`
        ]),
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${origin}${pair.pt}"/>`,
    ...(pair.lastmod
      ? [`    <lastmod>${pair.lastmod.toISOString()}</lastmod>`]
      : []),
    `    <changefreq>${pair.changefreq}</changefreq>`,
    `    <priority>${pair.priority}</priority>`,
    '  </url>'
  ].join('\n')
}

function renderPair(origin: string, pair: PagePair): string {
  return [
    renderUrlEntry(origin, pair, 'pt'),
    ...(pair.enIndexable === false ? [] : [renderUrlEntry(origin, pair, 'en')])
  ].join('\n')
}

/** Languages each entity has text in, as `id -> Set<lang>` */
function langsById(rows: { id: number; lang: string }[]) {
  const out = new Map<number, Set<string>>()
  for (const { id, lang } of rows) {
    out.set(id, (out.get(id) ?? new Set()).add(lang))
  }
  return out
}

/**
 * Whether a reviewed intro (faculty, degree) leaves the EN page indexable: the
 * page's own rule, `isMostlyFallback([pickText('en', ...)])`, on the languages
 * the intro exists in.
 */
function isIntroEnIndexable(langs: Set<string> | undefined): boolean {
  const intro = pickText('en', {
    pt: langs?.has('pt') ? 'pt' : null,
    en: langs?.has('en') ? 'en' : null
  })
  return !isMostlyFallback([intro])
}

const COURSE_FALLBACK_FIELDS = ['description', 'assessment'] as const

/**
 * The course page's `enContentFellBack`, from the languages each field has
 * rows in: per field `pickTextEither('en', ...)`, else the legacy column (no
 * language, never a fallback); bibliography never counts. See
 * `pickCourseContent` in `courses.$courseId.tsx`.
 */
function isCourseEnIndexable(
  fieldLangs: Map<string, Set<string>> | undefined,
  legacy: { description: string | null; assessment: string | null }
): boolean {
  const picked = COURSE_FALLBACK_FIELDS.map(
    (field): Localized<unknown> | null => {
      const langs = fieldLangs?.get(field)
      return (
        pickTextEither('en', {
          pt: langs?.has('pt') ? 'pt' : null,
          en: langs?.has('en') ? 'en' : null
        } satisfies Partial<Record<ContentLang, string | null>>) ??
        (legacy[field] ? { value: null, lang: 'en', fellBack: false } : null)
      )
    }
  )
  return !isMostlyFallback(picked)
}

function latest(...dates: (Date | null | undefined)[]): Date | null {
  return dates.reduce<Date | null>(
    (acc, d) => (d && (!acc || d > acc) ? d : acc),
    null
  )
}

export async function loader({ request }: { request: Request }) {
  const db = database()
  const origin = getRequestOrigin(request)

  const [
    universities,
    universityIntroLangs,
    faculties,
    degrees,
    courses,
    feedbackStats,
    identicalPairs,
    fees,
    admissionPages,
    facultyIntroLangs,
    degreeIntroLangs,
    courseTextLangs
  ] = await Promise.all([
    db
      .select({ id: schema.universities.id, slug: schema.universities.slug })
      .from(schema.universities),
    db
      .selectDistinct({
        id: schema.universityDetails.universityId,
        lang: schema.universityDetails.lang
      })
      .from(schema.universityDetails)
      .where(
        and(
          isNotNull(schema.universityDetails.reviewedAt),
          ne(schema.universityDetails.description, '')
        )
      ),
    db
      .select({
        id: schema.faculties.id,
        slug: schema.faculties.slug,
        universityId: schema.faculties.universityId
      })
      .from(schema.faculties),
    db
      .select({
        id: schema.degrees.id,
        facultyId: schema.faculties.id,
        facultySlug: schema.faculties.slug,
        degreeSlug: schema.degrees.slug
      })
      .from(schema.degrees)
      .innerJoin(
        schema.faculties,
        eq(schema.degrees.facultyId, schema.faculties.id)
      ),
    db
      .select({
        id: schema.courses.id,
        degreeId: schema.courses.degreeId,
        description: schema.courses.description,
        assessment: schema.courses.assessment,
        bibliography: schema.courses.bibliography,
        updatedAt: schema.courses.updatedAt
      })
      .from(schema.courses),
    db
      .select({
        courseId: schema.feedback.courseId,
        count: sql<number>`count(*)::integer`,
        lastApprovedAt: max(schema.feedback.approvedAt)
      })
      .from(schema.feedback)
      .where(isNotNull(schema.feedback.approvedAt))
      .groupBy(schema.feedback.courseId),
    db
      .select({
        sourceCourseId: schema.courseRelationships.sourceCourseId,
        targetCourseId: schema.courseRelationships.targetCourseId
      })
      .from(schema.courseRelationships)
      .where(eq(schema.courseRelationships.relationshipType, 'identical')),
    // Faculties with a propinas page worth indexing: this year's fee on
    // enough listed degrees (the page's own noindex rule)
    db.execute<{ slug: string; n: number; fetched_at: string | null }>(sql`
        SELECT fa.slug, count(DISTINCT d.id)::int AS n,
          max(f.fetched_at) AS fetched_at
        FROM degree_fees f
        JOIN degrees d ON d.id = f.degree_id
        JOIN degree_stats ds ON ds.degree_id = d.id AND ds.course_count > 0
        -- Own degrees only, as the page: a joint degree's fee is its primary's
        JOIN faculties fa ON fa.id = d.faculty_id
        WHERE f.school_year = ${getCurrentSchoolYear()}
          AND fa.slug IS NOT NULL
          AND d.type IN (${sql.join(
            FEE_PAGE_TYPES.map((t) => sql`${t}`),
            sql`, `
          )})
        GROUP BY fa.slug
      `),
    // Faculties with an indexed candidaturas page: a reviewed guide of the
    // faculty's own (isAdmissionsPageIndexable) and a degree it covers. A
    // partner's joint degrees follow their primary's guides, so they don't count
    db.execute<{ slug: string; reviewed_at: string | null }>(sql`
        SELECT fa.slug, max(g.reviewed_at) AS reviewed_at
        FROM admission_guides g
        JOIN faculties fa ON fa.id = g.faculty_id
        WHERE g.degree_id IS NULL AND g.reviewed_at IS NOT NULL
          AND fa.slug IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM degrees d
            JOIN degree_stats ds ON ds.degree_id = d.id AND ds.course_count > 0
            WHERE d.faculty_id = fa.id AND d.slug IS NOT NULL
              AND d.type NOT IN ('minor', 'other')
              AND (g.degree_type IS NULL OR d.type = g.degree_type)
          )
        GROUP BY fa.slug
      `),
    // Languages of each reviewed intro and course text, for the EN pages'
    // fallback `noindex` (decision 8). Only which languages exist, not the text.
    db
      .selectDistinct({
        id: schema.facultyDetails.facultyId,
        lang: schema.facultyDetails.lang
      })
      .from(schema.facultyDetails)
      .where(
        and(
          isNotNull(schema.facultyDetails.reviewedAt),
          ne(schema.facultyDetails.description, '')
        )
      ),
    db
      .selectDistinct({
        id: schema.degreeDetails.degreeId,
        lang: schema.degreeDetails.lang
      })
      .from(schema.degreeDetails)
      .where(
        and(
          isNotNull(schema.degreeDetails.reviewedAt),
          ne(schema.degreeDetails.description, '')
        )
      ),
    // Same rows the course page reads: originals, and translations once reviewed
    db
      .selectDistinct({
        courseId: schema.courseTexts.courseId,
        field: schema.courseTexts.field,
        lang: schema.courseTexts.lang
      })
      .from(schema.courseTexts)
      .where(
        and(
          inArray(schema.courseTexts.field, [...COURSE_FALLBACK_FIELDS]),
          sql`(${schema.courseTexts.source} <> 'translation' or ${schema.courseTexts.reviewedAt} is not null)`
        )
      )
  ])

  const universityLangs = langsById(universityIntroLangs)
  const facultyLangs = langsById(facultyIntroLangs)
  const degreeLangs = langsById(degreeIntroLangs)
  const courseFieldLangs = new Map<number, Map<string, Set<string>>>()
  for (const { courseId, field, lang } of courseTextLangs) {
    const fields = courseFieldLangs.get(courseId) ?? new Map()
    fields.set(field, (fields.get(field) ?? new Set()).add(lang))
    courseFieldLangs.set(courseId, fields)
  }

  // A course page shows its own feedback plus that of its "identical"
  // courses (see getFeedbackWhereCondition), so count it the same way here.
  // Done in memory: one grouped scan beats a correlated subquery per course.
  const statsByCourse = new Map(feedbackStats.map((f) => [f.courseId, f]))
  const identicalTo = new Map<number, number[]>()
  for (const { sourceCourseId, targetCourseId } of identicalPairs) {
    identicalTo.set(sourceCourseId, [
      ...(identicalTo.get(sourceCourseId) ?? []),
      targetCourseId
    ])
  }

  const degreeLastmod = new Map<number, Date>()
  const indexableCourses = courses.flatMap((course) => {
    const stats = [course.id, ...(identicalTo.get(course.id) ?? [])]
      .map((id) => statsByCourse.get(id))
      .filter((s) => s !== undefined)
    const totalFeedbackCount = stats.reduce((sum, s) => sum + s.count, 0)
    if (!isCourseIndexable({ ...course, totalFeedbackCount })) return []

    const lastmod = latest(
      course.updatedAt,
      ...stats.map((s) => s.lastApprovedAt)
    )
    if (course.degreeId && lastmod) {
      const current = latest(degreeLastmod.get(course.degreeId), lastmod)
      if (current) degreeLastmod.set(course.degreeId, current)
    }
    return [
      {
        id: course.id,
        lastmod,
        enIndexable: isCourseEnIndexable(
          courseFieldLangs.get(course.id),
          course
        )
      }
    ]
  })

  // By primary only: a partner's hub doesn't move with its joint degrees'
  // reviews. Good enough for a hint; feed it from faculty_degrees if it matters
  const facultyLastmod = new Map<number, Date>()
  for (const degree of degrees) {
    const current = latest(
      facultyLastmod.get(degree.facultyId),
      degreeLastmod.get(degree.id)
    )
    if (current) facultyLastmod.set(degree.facultyId, current)
  }

  const universityLastmod = new Map<number, Date>()
  for (const faculty of faculties) {
    if (!faculty.universityId) continue
    const current = latest(
      universityLastmod.get(faculty.universityId),
      facultyLastmod.get(faculty.id)
    )
    if (current) universityLastmod.set(faculty.universityId, current)
  }

  const staticPairs: PagePair[] = [
    {
      pt: getLocalePath('home', 'pt'),
      en: getLocalePath('home', 'en'),
      changefreq: 'weekly',
      priority: 1.0
    },
    {
      pt: getLocalePath('browse', 'pt'),
      en: getLocalePath('browse', 'en'),
      changefreq: 'weekly',
      priority: 0.9
    },
    {
      pt: getLocalePath('supporters', 'pt'),
      en: getLocalePath('supporters', 'en'),
      changefreq: 'monthly',
      priority: 0.5
    },
    {
      pt: getLocalePath('terms', 'pt'),
      en: getLocalePath('terms', 'en'),
      changefreq: 'yearly',
      priority: 0.3
    },
    {
      pt: getLocalePath('privacy', 'pt'),
      en: getLocalePath('privacy', 'en'),
      changefreq: 'yearly',
      priority: 0.3
    }
  ]

  const dynamicPairs: PagePair[] = [
    ...universities
      .filter((u) => u.slug)
      .map((u) => ({
        pt: getUniversityPath('pt', u.slug),
        en: getUniversityPath('en', u.slug),
        changefreq: 'weekly',
        priority: 0.7,
        lastmod: universityLastmod.get(u.id),
        enIndexable: isIntroEnIndexable(universityLangs.get(u.id))
      })),
    ...faculties
      .filter((f) => f.slug)
      .map((f) => ({
        pt: `/${f.slug}`,
        en: `/en/${f.slug}`,
        changefreq: 'weekly',
        priority: 0.7,
        lastmod: facultyLastmod.get(f.id),
        enIndexable: isIntroEnIndexable(facultyLangs.get(f.id))
      })),
    ...degrees
      .filter((d) => d.facultySlug && d.degreeSlug)
      .map((d) => ({
        pt: `/${d.facultySlug}/${d.degreeSlug}`,
        en: `/en/${d.facultySlug}/${d.degreeSlug}`,
        changefreq: 'weekly',
        priority: 0.8,
        lastmod: degreeLastmod.get(d.id),
        enIndexable: isIntroEnIndexable(degreeLangs.get(d.id))
      })),
    // Each degree's course browser, indexed like the degree page itself
    ...degrees
      .filter((d) => d.facultySlug && d.degreeSlug)
      .map((d) => ({
        pt: getDegreeCoursesPath('pt', d.facultySlug!, d.degreeSlug!),
        en: getDegreeCoursesPath('en', d.facultySlug!, d.degreeSlug!),
        changefreq: 'weekly',
        priority: 0.8,
        lastmod: degreeLastmod.get(d.id)
      })),
    // Each faculty's propinas page; refreshed yearly, so lastmod is the fetch
    // Each faculty's candidaturas page; dates change through the year
    ...admissionPages.map((a) => ({
      pt: getFacultyAdmissionsPath('pt', a.slug),
      en: getFacultyAdmissionsPath('en', a.slug),
      changefreq: 'weekly',
      priority: 0.7,
      lastmod: a.reviewed_at ? new Date(a.reviewed_at) : null
    })),
    ...fees
      .filter((f) => Number(f.n) >= FEES_PAGE_MIN_INDEXED)
      .map((f) => ({
        pt: getFacultyFeesPath('pt', f.slug),
        en: getFacultyFeesPath('en', f.slug),
        changefreq: 'monthly',
        priority: 0.7,
        lastmod: f.fetched_at ? new Date(f.fetched_at) : null
      })),
    ...indexableCourses.map((c) => ({
      pt: `/cadeiras/${c.id}`,
      en: `/en/courses/${c.id}`,
      changefreq: 'weekly',
      priority: 0.9,
      lastmod: c.lastmod,
      enIndexable: c.enIndexable
    }))
  ]

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...[...staticPairs, ...dynamicPairs].map((pair) =>
      renderPair(origin, pair)
    ),
    '</urlset>'
  ].join('\n')

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml',
      'Cache-Control': 'public, max-age=3600'
    }
  })
}
