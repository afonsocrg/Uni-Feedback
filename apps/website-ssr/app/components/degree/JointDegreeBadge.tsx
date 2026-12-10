import { cn, Popover, PopoverContent, PopoverTrigger } from '@uni-feedback/ui'
import { Handshake } from 'lucide-react'
import type { ReactNode } from 'react'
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

/** Logos shown before "+X" */
const MAX_LOGOS = 3

/**
 * A joint degree's mark in a degree listing (faculty hub and type pages, the
 * university's degree lists): a handshake, the logos of the other schools on
 * the site that have one (at most three), then "+X" counting every other
 * school: past the third, on the site with no logo, or not on the site (no
 * logo, initials or name for those: Afonso, 2026-12-10). Tapped or clicked, it
 * says "Curso em associação com ..." naming every other school (or `children`:
 * the course page puts its linked `JointDegreeNote` there).
 * Renders nothing for a degree taught by one school.
 */
export function JointDegreeBadge({
  schools,
  degreeSlug,
  pageSlug,
  surface,
  className,
  children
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
    | 'course_page'
  className?: string
  /** Replaces the popover's sentence */
  children?: ReactNode
}) {
  const { t } = useTranslation('browse')
  if (schools.length === 0) return null
  const shown = schools.filter((s) => s.slug && s.logo).slice(0, MAX_LOGOS)
  const more = schools.length - shown.length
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
        className={cn(
          'mt-0.5 inline-flex cursor-pointer items-center gap-1 rounded text-muted-foreground hover:text-foreground',
          className
        )}
        aria-label={`${t('degree_page.joint.with')} ${sentence}`}
      >
        <Handshake className="size-3.5 shrink-0" aria-hidden />
        {shown.map((s) => (
          <SchoolLogo
            key={s.slug}
            logo={s.logo!}
            name={s.name}
            shortName={s.label}
            size="xs"
            decorative
          />
        ))}
        {more > 0 && <span className="text-xs">+{more}</span>}
      </PopoverTrigger>
      <PopoverContent className="w-72 text-sm text-muted-foreground">
        {children ?? `${t('degree_page.joint.with')} ${sentence}.`}
      </PopoverContent>
    </Popover>
  )
}
