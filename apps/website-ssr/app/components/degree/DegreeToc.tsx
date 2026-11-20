import { cn } from '@uni-feedback/ui'
import { useTranslation } from 'react-i18next'
import type { DegreeSectionId } from '~/utils/analytics'
import { scrollToSection, type TocSection } from './scrollSpy'

/** Desktop: the sticky list on the right. */
export function DegreeTocSidebar<Id extends string = DegreeSectionId>({
  sections,
  current,
  onNavigate
}: {
  sections: TocSection<Id>[]
  current: Id | null
  onNavigate: (id: Id) => void
}) {
  const { t } = useTranslation('browse')
  return (
    <nav
      aria-label={t('degree_page.toc_label')}
      className="sticky top-24 text-sm"
    >
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {t('degree_page.toc_label')}
      </p>
      <ul>
        {sections.map((section) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              aria-current={current === section.id ? 'location' : undefined}
              onClick={(event) => {
                event.preventDefault()
                onNavigate(section.id)
                scrollToSection(section.id)
              }}
              className={cn(
                'block border-l-2 py-1.5 pl-3 transition-colors',
                current === section.id
                  ? 'border-primaryBlue font-semibold text-foreground'
                  : 'border-border text-muted-foreground hover:text-foreground'
              )}
            >
              {section.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
