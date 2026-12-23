import { useTranslation } from 'react-i18next'
import { useLang } from '~/hooks'
import {
  analytics,
  getPageName,
  type FeedbackLinkSource
} from '~/utils/analytics'
import { getReviewPath } from '~/utils/i18n-routes'
import { SectionShell } from '../degree/DegreeSections'
import {
  FeedArrows,
  FeedTrack,
  useFeedScroll,
  type FeedFeedback,
  type FeedScrollMethod
} from './FeedbackFeed'

/**
 * "Feedback dos alunos" on the degree and faculty pages: the latest written
 * reviews of their courses in the homepage's feed, and a quiet invitation to
 * add one. Without it a degree with few reviews looks like it has none: they
 * sit inside one or two of its 40 courses.
 */
export function FeedbackSection({
  feedbacks,
  feedKey,
  source,
  onScrolled,
  onCardClick
}: {
  feedbacks: FeedFeedback[]
  /** The page's path: another page's feed starts over */
  feedKey: string
  /** Tags the "leave your feedback" link */
  source: Extract<FeedbackLinkSource, 'degree_page' | 'faculty_page'>
  onScrolled: (method: FeedScrollMethod) => void
  onCardClick: (feedback: FeedFeedback, position: number) => void
}) {
  const { t } = useTranslation('browse')
  const lang = useLang()
  const feed = useFeedScroll(onScrolled, feedKey)
  // One or two cards fit whole: arrows would do nothing
  const fits = feed.atStart && feed.atEnd

  return (
    <SectionShell
      id="feedback"
      title={t('feedback_section.title')}
      action={
        fits ? undefined : (
          <FeedArrows feed={feed} className="hidden shrink-0 md:block" />
        )
      }
    >
      <FeedTrack
        feed={feed}
        feedbacks={feedbacks}
        rows={1}
        onCardClick={onCardClick}
      />
      <p className="mt-3 text-sm text-muted-foreground">
        {t('feedback_section.cta_question')}{' '}
        <a
          href={getReviewPath(lang, source)}
          onClick={() =>
            analytics.navigation.feedbackFormLinkClicked({
              source,
              referrerPage: getPageName(window.location.pathname)
            })
          }
          className="underline underline-offset-2 hover:text-foreground"
        >
          {t('feedback_section.cta_link')}
        </a>
      </p>
    </SectionShell>
  )
}
