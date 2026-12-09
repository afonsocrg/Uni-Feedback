import type { DegreeSchool } from '@uni-feedback/db'
import { ExternalLink, Handshake } from 'lucide-react'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import { analytics } from '~/utils/analytics'
import { getDegreePath } from '~/utils/i18n-routes'

/**
 * "Curso em associação com ...": a joint degree's other schools, under the
 * degree's header (skill `joint-degrees`). A school on the site links to its
 * page for this degree; one we don't cover is its name, linking out to its own
 * site (else its registry page). The school whose page this is is left out.
 * Renders nothing for a degree taught by one school.
 */
export function JointDegreeNote({
  schools,
  currentFacultyId,
  degreeSlug,
  facultySlug
}: {
  schools: DegreeSchool[]
  /** The faculty whose page this is (the URL's): not listed */
  currentFacultyId: number
  degreeSlug: string | null
  /** The URL's faculty slug, for analytics */
  facultySlug: string | null
}) {
  const { t } = useTranslation('browse')
  const lang = useLang()
  const others = schools.filter((s) => s.faculty?.id !== currentFacultyId)
  if (others.length === 0) return null

  const track = (school: DegreeSchool, isExternal: boolean) => {
    if (!facultySlug || !degreeSlug) return
    analytics.discovery.jointDegreeSchoolClicked({
      facultySlug,
      degreeSlug,
      targetFacultySlug: school.faculty?.slug ?? null,
      isPrimary: school.isPrimary,
      isExternal
    })
  }

  const label = (school: DegreeSchool) => {
    if (school.faculty) return school.faculty.shortName
    // A unit already named after its university (a campus: "Universidade
    // Nova de Lisboa (Campus Cairo)") doesn't repeat it
    return school.universityName && !school.name.includes(school.universityName)
      ? `${school.name} (${school.universityName})`
      : school.name
  }

  const items = others.map((school) => {
    if (school.faculty?.slug && degreeSlug) {
      return (
        <Link
          key={`f${school.faculty.id}`}
          to={getDegreePath(lang, school.faculty.slug, degreeSlug)}
          title={
            (lang === 'en' && school.faculty.nameEn) || school.faculty.name
          }
          className="font-medium text-primaryBlue hover:underline"
          onClick={() => track(school, false)}
        >
          {label(school)}
        </Link>
      )
    }
    if (school.externalUrl) {
      return (
        <a
          key={`x${school.institutionId}`}
          href={school.externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 font-medium text-primaryBlue hover:underline"
          onClick={() => track(school, true)}
        >
          {label(school)}
          <ExternalLink className="size-3" aria-hidden="true" />
          <span className="sr-only">{t('degree_page.joint.external')}</span>
        </a>
      )
    }
    return <span key={`n${school.institutionId}`}>{label(school)}</span>
  })

  return (
    <p
      className="mt-3 mb-4 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground"
      data-testid="joint-degree-note"
    >
      <Handshake className="size-4 shrink-0" aria-hidden />
      <span>{t('degree_page.joint.with')}</span>
      {items.map((item, i) => (
        <Fragment key={i}>
          {item}
          {i < items.length - 2 && <span className="-ml-1.5">,</span>}
          {i === items.length - 2 && <span>{t('degree_page.joint.and')}</span>}
        </Fragment>
      ))}
    </p>
  )
}
