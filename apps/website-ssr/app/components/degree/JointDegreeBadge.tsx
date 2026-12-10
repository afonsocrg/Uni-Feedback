import { Popover, PopoverContent, PopoverTrigger } from '@uni-feedback/ui'
import { Handshake } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { analytics } from '~/utils/analytics'
import { SchoolLogo } from '../common/SchoolLogo'

/**
 * Another school that teaches a joint degree, as a listing row needs it
 * (`lib/jointSchools.server.ts`): a faculty on the site has a slug and maybe a
 * logo; a school we don't cover is only a label, for the sentence.
 */
export interface JointSchool {
  slug: string | null
  /** Short name on the site ("FCUL"); else the registry's name */
  label: string
  name: string
  logo: string | null
}

/** Logos shown before "+N" */
const MAX_LOGOS = 3

/**
 * A joint degree's mark in a degree listing (faculty hub and type pages, the
 * university's degree lists): a handshake and the logos of the other schools
 * on the site (at most three, then "+N"). Tapped or clicked, it says "Curso em
 * associação com ..." with every other school, those we don't cover included.
 * Renders nothing for a degree taught by one school.
 */
export function JointDegreeBadge({
  schools,
  degreeSlug,
  pageSlug,
  surface
}: {
  /** The degree's schools other than the row's own */
  schools: JointSchool[]
  degreeSlug: string | null
  /** The page's faculty or university slug, for analytics */
  pageSlug: string
  surface:
    | 'faculty_hub'
    | 'faculty_type_page'
    | 'university_degrees'
    | 'university_bachelors'
}) {
  const { t } = useTranslation('browse')
  if (schools.length === 0) return null
  const onSite = schools.filter((s) => s.slug)
  const shown = onSite.slice(0, MAX_LOGOS)
  const more = onSite.length - shown.length
  const labels = schools.map((s) => s.label)
  const sentence =
    labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join(', ')} ${t('degree_page.joint.and')} ${labels.at(-1)}`

  return (
    <Popover
      onOpenChange={(open) => {
        if (open)
          analytics.discovery.jointDegreeBadgeOpened({
            pageSlug,
            degreeSlug: degreeSlug ?? '',
            surface
          })
      }}
    >
      <PopoverTrigger
        className="mt-0.5 inline-flex cursor-pointer items-center gap-1 rounded text-muted-foreground hover:text-foreground"
        aria-label={`${t('degree_page.joint.with')} ${sentence}`}
      >
        <Handshake className="size-3.5 shrink-0" aria-hidden />
        {shown.map((s) =>
          s.logo ? (
            <SchoolLogo
              key={s.slug}
              logo={s.logo}
              name={s.name}
              shortName={s.label}
              size="xs"
              decorative
            />
          ) : (
            <span key={s.slug} className="text-xs">
              {s.label}
            </span>
          )
        )}
        {more > 0 && <span className="text-xs">+{more}</span>}
      </PopoverTrigger>
      <PopoverContent className="w-72 text-sm text-muted-foreground">
        {t('degree_page.joint.with')} {sentence}.
      </PopoverContent>
    </Popover>
  )
}
