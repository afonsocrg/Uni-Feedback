import { Button } from '@uni-feedback/ui'
import { MessageCircleQuestion } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLang, useShowChatEntryPoints } from '~/hooks'
import { getLocalePath } from '~/utils/i18n-routes'

type ChatSource =
  | 'course_page'
  | 'degree_page'
  | 'degree_page_list_end'
  | 'faculty_page'
  | 'browse_page'

/** The chat page, scoped to what the student was looking at */
function chatHref(
  lang: ReturnType<typeof useLang>,
  {
    source,
    courseId,
    degreeId,
    facultyId,
    name
  }: {
    source: ChatSource
    courseId?: number
    degreeId?: number
    facultyId?: number
    name: string
  }
) {
  const params = new URLSearchParams({ source })
  if (courseId) params.set('courseId', String(courseId))
  if (degreeId) params.set('degreeId', String(degreeId))
  if (facultyId) params.set('facultyId', String(facultyId))
  // Display only, so the chat can name what it is scoped to before a chat row
  // exists. The scope itself is always the id: this is a label, never trusted.
  if (name) params.set('scopeLabel', name)
  return `${getLocalePath('chat', lang)}?${params.toString()}`
}

interface AskChatButtonProps {
  name: string
  courseId?: number
  degreeId?: number
  facultyId?: number
  source: ChatSource
  variant?: 'default' | 'outline' | 'ghost' | 'link'
  size?: 'default' | 'sm'
  /** Overrides the "Perguntar sobre X" label, e.g. in a no-results state. */
  label?: string
  /**
   * Drops the label below `sm`, leaving the icon.
   *
   * For the copy that sits inside the search field: on a phone the field is
   * barely wider than the label, and the student is there to type.
   */
  compact?: boolean
  className?: string
}

/**
 * "Ask about this", from a course, degree or faculty page.
 *
 * This is the highest-leverage control in the chat, and not because of traffic.
 * Arriving here scopes the conversation, so "is this hard?" resolves with no
 * entity named at all. In the local runs that removed the entire class of
 * ambiguity failure that dominated the retrieval spike: no search, no "which
 * university did you mean?", straight to the reviews.
 */
export function AskChatButton({
  name,
  courseId,
  degreeId,
  facultyId,
  source,
  variant = 'default',
  size = 'default',
  label,
  compact = false,
  className
}: AskChatButtonProps) {
  const { t } = useTranslation('chat')
  const lang = useLang()
  const showChatEntryPoints = useShowChatEntryPoints()

  // Gated here rather than at each of the six call sites, so a page cannot
  // acquire a chat button that outlives the switch. Renders nothing at all:
  // these buttons sit inside headers and search fields where a disabled
  // control would just be a question the student cannot act on.
  if (!showChatEntryPoints) return null

  return (
    <Button variant={variant} size={size} className={className} asChild>
      <a href={chatHref(lang, { source, courseId, degreeId, facultyId, name })}>
        <MessageCircleQuestion className="size-4" />
        <span className={compact ? 'hidden sm:inline' : undefined}>
          {label ?? t('ask_about', { name })}
        </span>
      </a>
    </Button>
  )
}

/**
 * The chat as a muted line of footer copy, under a listing: "Não sabes qual
 * escolher? Pergunta ao Chat IA". Styled like `MissingItemNote` beside it.
 *
 * On a degree's course list this replaced the button inside the search field
 * (2026-11-24): there it competed with the search on every visit, and in five
 * weeks it brought one message from ~1,260 visitors. At the end of the list it
 * reaches the student who scrolled through and still hasn't decided.
 */
export function AskChatLink({
  name,
  degreeId,
  source,
  text,
  linkLabel
}: {
  name: string
  degreeId?: number
  source: ChatSource
  text: string
  linkLabel: string
}) {
  const lang = useLang()
  const showChatEntryPoints = useShowChatEntryPoints()
  if (!showChatEntryPoints) return null
  return (
    <p className="text-center text-sm text-muted-foreground">
      <span>{text} </span>
      <a
        href={chatHref(lang, { source, degreeId, name })}
        className="text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground"
      >
        {linkLabel}
      </a>
    </p>
  )
}
