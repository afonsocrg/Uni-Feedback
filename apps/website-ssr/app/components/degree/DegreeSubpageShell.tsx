import type { DegreeSchool } from '@uni-feedback/db'
import type { Degree, Faculty } from '@uni-feedback/db/schema'
import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import { type ErrorReportSurface } from '~/utils/analytics'
import type { CrumbUniversity } from '~/utils/breadcrumbs'
import { getDegreePath } from '~/utils/i18n-routes'
import { Breadcrumb } from '../common/Breadcrumb'
import { PageHeading } from '../common/PageHeading'
import { ReportErrorNote } from '../common/ReportErrorNote'
import { DegreeTocSidebar } from './DegreeToc'
import { JointDegreeNote } from './JointDegreeNote'
import { useScrollSpy, type TocSection } from './scrollSpy'

/**
 * The frame of a degree sub-page (`/ingresso`, `/saidas-profissionais`):
 * breadcrumb, an H1 for the page's query, then the sections with the same table
 * of contents as the degree page (sidebar on desktop, "Nesta página" sheet on
 * phones), and a link back to the degree page at the end.
 *
 * No back link under the H1 (removed 2026-10-30): the breadcrumb right above
 * already links to the degree, also on phones (it keeps the last two crumbs).
 *
 * A joint degree's note ("Curso em associação com ...") sits under the H1, as on
 * the degree page: these pages show the primary's data under a partner's
 * header, so they say the degree is joint too (Afonso, 2026-12-10).
 *
 * No tabs across the degree's pages (tried 2026-10-23): tabs read as views of
 * one page, and these are separate pages. The degree page is the hub; each of
 * its sections links to the page that goes deeper.
 */
export function DegreeSubpageShell({
  faculty,
  degree,
  university,
  universityName,
  crumb,
  title,
  sections,
  reportSurface,
  schools = [],
  children
}: {
  faculty: Faculty
  degree: Degree
  university: CrumbUniversity | null
  universityName: string | null
  /** The breadcrumb's last item ("Ingresso") */
  crumb: string
  title: string
  sections: TocSection<string>[]
  reportSurface: ErrorReportSurface
  /** Every school teaching the degree (`findDegreeBySlugs`); the joint note */
  schools?: DegreeSchool[]
  children: ReactNode
}) {
  const { t } = useTranslation('browse')
  const lang = useLang()
  const track = { facultySlug: faculty.slug, degreeSlug: degree.slug }
  // Section views are not tracked here (the page view says what rendered)
  const current = useScrollSpy(sections, track, () => {})

  // The URL faculty's university first: a partner of a joint degree can be at
  // another university than the primary
  const eyebrowUniversity = university?.name ?? universityName
  return (
    <div className="min-h-screen">
      <div className="container mx-auto px-4 pt-4">
        <Breadcrumb
          surface="degree_subpage"
          university={university}
          faculty={faculty}
          degree={degree}
          current={crumb}
        />
      </div>

      <div className="container mx-auto px-4 pb-16 pt-4 md:pt-6">
        <div className="mx-auto max-w-6xl lg:grid lg:grid-cols-[minmax(0,1fr)_13rem] lg:gap-12">
          <div className="min-w-0">
            <header className="mb-6">
              <PageHeading
                school={faculty}
                eyebrow={
                  eyebrowUniversity
                    ? `${faculty.name} · ${eyebrowUniversity}`
                    : faculty.name
                }
                title={title}
              />
              <JointDegreeNote
                schools={schools}
                currentFacultyId={faculty.id}
                degreeSlug={degree.slug}
                facultySlug={faculty.slug}
              />
            </header>

            {children}

            {faculty.slug && degree.slug && (
              <Link
                to={getDegreePath(lang, faculty.slug, degree.slug)}
                className="mt-10 inline-flex items-center gap-1.5 font-semibold text-primaryBlue hover:underline"
              >
                <ArrowLeft aria-hidden="true" className="size-4" />
                {t('degree_subpages.back', { acronym: degree.acronym })}
              </Link>
            )}

            <div className="mt-12">
              <ReportErrorNote
                surface={reportSurface}
                pageName={`${degree.acronym} (${faculty.shortName}), ${crumb}`}
                facultySlug={faculty.slug}
                degreeSlug={degree.slug}
              />
            </div>
          </div>

          <aside className="hidden lg:block">
            <DegreeTocSidebar
              sections={sections}
              current={current}
              onNavigate={() => {}}
            />
          </aside>
        </div>
      </div>
    </div>
  )
}
