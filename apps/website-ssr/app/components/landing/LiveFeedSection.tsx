import { useTranslation } from 'react-i18next'
import {
  FeedArrows,
  FeedTrack,
  useFeedScroll,
  type FeedFeedback
} from '~/components/feedback/FeedbackFeed'
import { analytics } from '~/utils/analytics'

interface LiveFeedSectionProps {
  feedbacks: FeedFeedback[]
}

export function LiveFeedSection({ feedbacks }: LiveFeedSectionProps) {
  const { t } = useTranslation('landing')
  // Whether anyone browses past the first cards
  const feed = useFeedScroll((method) =>
    analytics.landing.feedScrolled({ method })
  )

  if (feedbacks.length === 0) return null

  return (
    <section className="pb-8">
      <div className="container mx-auto px-4">
        <div className="max-w-5xl mx-auto">
          <div className="hidden md:flex justify-between items-center gap-2 mb-4">
            <span className="text-xs font-medium tracking-widest uppercase text-muted-foreground">
              {t('recent_feed.title')}
            </span>
            <FeedArrows feed={feed} />
          </div>

          <FeedTrack
            feed={feed}
            feedbacks={feedbacks}
            rows={2}
            onCardClick={(fb, position) =>
              analytics.landing.feedCardClicked({
                feedbackId: fb.id,
                courseId: fb.courseId,
                position
              })
            }
          />
        </div>
      </div>
    </section>
  )
}
