import { cn } from '@uni-feedback/ui'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { LandingFeedbackCard } from './cards/LandingFeedbackCard'

/**
 * A row of review cards that scrolls sideways: the homepage's live feed and the
 * degree page's "Feedback dos alunos". The hook holds the scroll state, so each
 * page can put the arrows where its title is.
 */

export interface FeedFeedback {
  id: number
  courseId: number
  rating: number
  workloadRating: number | null
  comment: string | null
  createdAt: Date | null
  course: {
    name: string
    degree: { faculty: { shortName: string } } | null
  }
}

export type FeedScrollMethod = 'arrow' | 'swipe'

interface FeedScroll {
  scrollRef: RefObject<HTMLDivElement | null>
  atStart: boolean
  atEnd: boolean
  scroll: (dir: 'left' | 'right') => void
}

/**
 * `onFirstScroll` fires once per `feedKey` (a page showing another feed after a
 * client-side navigation starts over). Autocapture only sees the desktop arrows;
 * a phone swipe leaves no trace, so the first horizontal scroll is reported here.
 */
export function useFeedScroll(
  onFirstScroll: (method: FeedScrollMethod) => void,
  feedKey?: string
): FeedScroll {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [atStart, setAtStart] = useState(true)
  const [atEnd, setAtEnd] = useState(false)
  const lastArrowAt = useRef(0)
  const onFirstScrollRef = useRef(onFirstScroll)
  onFirstScrollRef.current = onFirstScroll

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let reported = false
    el.scrollLeft = 0
    const updateBounds = () => {
      setAtStart(el.scrollLeft <= 0)
      setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1)
      if (el.scrollLeft > 0 && !reported) {
        reported = true
        // An arrow's smooth scroll lands here within a second of the click;
        // anything else is a swipe, a trackpad or a shift-wheel.
        onFirstScrollRef.current(
          Date.now() - lastArrowAt.current < 1000 ? 'arrow' : 'swipe'
        )
      }
    }
    updateBounds()
    el.addEventListener('scroll', updateBounds, { passive: true })
    window.addEventListener('resize', updateBounds)
    return () => {
      el.removeEventListener('scroll', updateBounds)
      window.removeEventListener('resize', updateBounds)
    }
  }, [feedKey])

  const scroll = useCallback((dir: 'left' | 'right') => {
    lastArrowAt.current = Date.now()
    scrollRef.current?.scrollBy({
      left: dir === 'right' ? 320 : -320,
      behavior: 'smooth'
    })
  }, [])

  return { scrollRef, atStart, atEnd, scroll }
}

/** The left and right arrows, for pointer users (phones swipe). */
export function FeedArrows({
  feed: { atStart, atEnd, scroll },
  className
}: {
  feed: FeedScroll
  className?: string
}) {
  const { t } = useTranslation('landing')
  const buttonClass =
    'cursor-pointer text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 disabled:cursor-default'
  return (
    <div className={cn('space-x-2', className)}>
      <button
        type="button"
        onClick={() => scroll('left')}
        disabled={atStart}
        className={buttonClass}
        aria-label={t('recent_feed.scroll_left')}
      >
        <ArrowLeft className="size-5" />
      </button>
      <button
        type="button"
        onClick={() => scroll('right')}
        disabled={atEnd}
        className={buttonClass}
        aria-label={t('recent_feed.scroll_right')}
      >
        <ArrowRight className="size-5" />
      </button>
    </div>
  )
}

export function FeedTrack({
  feed: { scrollRef, atStart, atEnd },
  feedbacks,
  rows,
  onCardClick
}: {
  feed: FeedScroll
  feedbacks: FeedFeedback[]
  /** Cards stacked in each column */
  rows: 1 | 2
  onCardClick: (feedback: FeedFeedback, position: number) => void
}) {
  const left = atStart ? 'black 0' : 'transparent 0, black 3rem'
  const right = atEnd
    ? 'black 100%'
    : 'black calc(100% - 3rem), transparent 100%'
  const mask = `linear-gradient(to right, ${left}, ${right})`

  return (
    <div
      className="relative"
      style={{ maskImage: mask, WebkitMaskImage: mask }}
    >
      <div
        ref={scrollRef}
        className="overflow-x-scroll [&::-webkit-scrollbar]:hidden"
        style={{ scrollbarWidth: 'none' }}
      >
        <div
          className={cn(
            'flex gap-4 pb-1 pl-1 pr-4',
            // A single row reads as a row when its cards share a height
            rows === 1 ? 'items-stretch' : 'items-start'
          )}
        >
          {Array.from(
            { length: Math.ceil(feedbacks.length / rows) },
            (_, i) => (
              <div
                key={i}
                className="grid w-72 flex-shrink-0 grid-cols-1 gap-4"
              >
                {feedbacks.slice(i * rows, (i + 1) * rows).map((fb, j) => (
                  <LandingFeedbackCard
                    key={fb.id}
                    feedback={fb}
                    onClick={() => onCardClick(fb, i * rows + j)}
                  />
                ))}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  )
}
