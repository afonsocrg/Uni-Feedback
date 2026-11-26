import { Button, cn, Markdown } from '@uni-feedback/ui'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * A plan's or a plan version's description, collapsed past a few lines with a
 * "Mostrar mais" button. The threshold is in lines, fewer on phones (where the
 * text column is narrow and the plan should show up without scrolling) than on
 * wider screens: `line-clamp-3 sm:line-clamp-4`. Like the feedback cards, the
 * full text is always in the page (search engines read it all), and whether
 * the clamp hides anything is measured on the client, so a short text gets no
 * button on any width.
 */
export function PlanDescription({
  text,
  onToggle
}: {
  text: string
  /** Called when the reader expands or collapses it (for analytics) */
  onToggle?: (expanded: boolean) => void
}) {
  const { t } = useTranslation('browse')
  const ref = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  // Until measured on the client, a length guess, so the server render rarely
  // has to add or drop the button
  const [overflows, setOverflows] = useState(text.length > 250)

  // Lines depend on the width: measure whether the collapsed text overflows,
  // and again whenever it resizes (a phone turned, a window narrowed)
  useEffect(() => {
    const el = ref.current
    if (!el || expanded) return
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [text, expanded])

  return (
    <div className="text-sm text-foreground">
      <div
        ref={ref}
        className={cn(!expanded && 'line-clamp-3 sm:line-clamp-4')}
      >
        <Markdown>{text}</Markdown>
      </div>
      {(overflows || expanded) && (
        <Button
          variant="link"
          size="sm"
          onClick={() => {
            setExpanded(!expanded)
            onToggle?.(!expanded)
          }}
          className="mt-1 h-auto p-0 text-sm"
        >
          {expanded ? t('degree_page.show_less') : t('degree_page.show_more')}
        </Button>
      )}
    </div>
  )
}
