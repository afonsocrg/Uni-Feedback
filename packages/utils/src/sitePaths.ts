/**
 * Paths of the website's resource pages (courses, degrees, faculties,
 * universities and their sub-pages), in either language.
 *
 * Shared so the API builds the same links the site does: the chat links every
 * course and degree it names, and an English answer has to point at the English
 * page (/en/courses/12, not /cadeiras/12). The site re-exports these from
 * `app/utils/i18n-routes.ts`; the segments must match its `route-map.ts`.
 *
 * Portuguese is the default language and has no prefix; English lives under
 * /en.
 */

export type SiteLang = 'pt' | 'en'

const COURSE_SEGMENT: Record<SiteLang, string> = {
  pt: 'cadeiras',
  en: 'courses'
}

const FEES_SEGMENT: Record<SiteLang, string> = {
  pt: 'propinas',
  en: 'tuition-fees'
}

const ADMISSIONS_SEGMENT: Record<SiteLang, string> = {
  pt: 'candidaturas',
  en: 'admissions'
}

const DEGREE_SUBPAGE_SEGMENT = {
  admission: { pt: 'ingresso', en: 'admission' },
  careers: { pt: 'saidas-profissionais', en: 'careers' }
} as const satisfies Record<string, Record<SiteLang, string>>

export type DegreeSubpage = keyof typeof DEGREE_SUBPAGE_SEGMENT

function langPrefix(lang: SiteLang): string {
  return lang === 'en' ? '/en' : ''
}

/** /cadeiras/12, /en/courses/12 */
export function getCoursePath(lang: SiteLang, courseId: number): string {
  return `${langPrefix(lang)}/${COURSE_SEGMENT[lang]}/${courseId}`
}

/** /ist, /en/ist */
export function getFacultyPath(lang: SiteLang, facultySlug: string): string {
  return `${langPrefix(lang)}/${facultySlug}`
}

/**
 * /ist/propinas, /en/ist/tuition-fees; with `section`, its anchor there (a
 * type's table: `#mestrados`)
 */
export function getFacultyFeesPath(
  lang: SiteLang,
  facultySlug: string,
  section?: string | null
): string {
  const path = `${getFacultyPath(lang, facultySlug)}/${FEES_SEGMENT[lang]}`
  return section ? `${path}#${section}` : path
}

/**
 * /nova-sbe/candidaturas, /en/nova-sbe/admissions; with `section`, its anchor
 * there (`#mestrados`, from `applySectionId`)
 */
export function getFacultyAdmissionsPath(
  lang: SiteLang,
  facultySlug: string,
  section?: string | null
): string {
  const path = `${getFacultyPath(lang, facultySlug)}/${ADMISSIONS_SEGMENT[lang]}`
  return section ? `${path}#${section}` : path
}

/** /ist/leic-a, /en/ist/leic-a */
export function getDegreePath(
  lang: SiteLang,
  facultySlug: string,
  degreeSlug: string
): string {
  return `${getFacultyPath(lang, facultySlug)}/${degreeSlug}`
}

/** A degree's course browser: /ist/leic-a/cadeiras, /en/ist/leic-a/courses */
export function getDegreeCoursesPath(
  lang: SiteLang,
  facultySlug: string,
  degreeSlug: string
): string {
  return `${getDegreePath(lang, facultySlug, degreeSlug)}/${COURSE_SEGMENT[lang]}`
}

/** /ist/leic-a/ingresso, /en/ist/leic-a/careers */
export function getDegreeSubpagePath(
  lang: SiteLang,
  facultySlug: string,
  degreeSlug: string,
  page: DegreeSubpage
): string {
  return `${getDegreePath(lang, facultySlug, degreeSlug)}/${DEGREE_SUBPAGE_SEGMENT[page][lang]}`
}

/** /ist/leic-a/ingresso, /en/ist/leic-a/admission */
export function getDegreeAdmissionPath(
  lang: SiteLang,
  facultySlug: string,
  degreeSlug: string
): string {
  return getDegreeSubpagePath(lang, facultySlug, degreeSlug, 'admission')
}

/** /ist/leic-a/saidas-profissionais, /en/ist/leic-a/careers */
export function getDegreeCareersPath(
  lang: SiteLang,
  facultySlug: string,
  degreeSlug: string
): string {
  return getDegreeSubpagePath(lang, facultySlug, degreeSlug, 'careers')
}

/** /unis/ulisboa, /en/unis/ulisboa */
export function getUniversityPath(lang: SiteLang, uniSlug: string): string {
  return `${langPrefix(lang)}/unis/${uniSlug}`
}

/** The path without its /en prefix: /en/ist/leic-a -> /ist/leic-a */
export function stripLangPrefix(path: string): string {
  return path === '/en' ? '/' : path.replace(/^\/en(?=\/)/, '')
}

/**
 * What kind of page a site link points at, in either language: /cadeiras/12 and
 * /en/courses/12 are courses, /ist/leic-a and /en/ist/leic-a degrees, /ist and
 * /en/ist faculties. Takes a path or a full URL. Only for the shapes the chat
 * links to (it reads the analytics type of a clicked answer link).
 */
export function siteEntityType(href: string): 'course' | 'degree' | 'faculty' {
  const path = stripLangPrefix(href.replace(/^https?:\/\/[^/]+/, ''))
  if (
    path.startsWith(`/${COURSE_SEGMENT.pt}/`) ||
    path.startsWith(`/${COURSE_SEGMENT.en}/`)
  )
    return 'course'
  // Degree pages are /:facultySlug/:degreeSlug, faculty pages /:facultySlug.
  const segments = path.replace(/^\/|\/$/g, '').split('/')
  return segments.length >= 2 ? 'degree' : 'faculty'
}

/** Joins an origin and a site path: https://uni-feedback.com + /cadeiras/12 */
export function getSiteUrl(origin: string, path: string): string {
  return `${origin.replace(/\/+$/, '')}${path}`
}
