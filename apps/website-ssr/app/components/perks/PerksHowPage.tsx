import { Button } from '@uni-feedback/ui'
import { CalendarRange } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import { analytics } from '~/utils/analytics'
import { getLocalePath, getReviewPath } from '~/utils/i18n-routes'

const linkClass =
  'font-medium text-primaryBlue underline-offset-4 hover:underline'

function Step({
  marker,
  title,
  id,
  children
}: {
  /** A step number, or an icon for the part after the steps */
  marker: number | React.ComponentType<{ className?: string }>
  title: string
  id?: string
  children: ReactNode
}) {
  const Icon = typeof marker === 'number' ? null : marker
  const number = typeof marker === 'number' ? marker : null
  return (
    <section id={id} className="flex scroll-mt-24 gap-4">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted font-semibold text-foreground">
        {Icon ? (
          <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
        ) : (
          number
        )}
      </div>
      <div className="space-y-2 text-muted-foreground">
        <h2 className="text-lg font-semibold text-foreground">{title}</h2>
        {children}
      </div>
    </section>
  )
}

/**
 * The window's dates, from the start of the previous semester (perks D15):
 * points count since `since`; on `change` the count moves on to `next`.
 * Windows start on 1 March and 1 September, Lisbon time.
 */
function windowDates(countsSince: Date, lang: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Lisbon',
    year: 'numeric',
    month: 'numeric'
  }).formatToParts(countsSince)
  const year = Number(parts.find((part) => part.type === 'year')!.value)
  const month = Number(parts.find((part) => part.type === 'month')!.value)
  const format = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'pt-PT', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })
  // Noon UTC on the 1st: the same calendar day wherever it's formatted.
  const firstOf = (monthsLater: number) =>
    format.format(new Date(Date.UTC(year, month - 1 + monthsLater, 1, 12)))
  return { since: firstOf(0), next: firstOf(6), change: firstOf(12) }
}

/**
 * `/vantagens/como-funciona` (Afonso, 2026-12-20, Q30; reordered 2026-12-21):
 * why perks exist, then three steps from the student's side (contribute,
 * choose a perk, use it; Afonso 2026-12-22), how points unlock them (with a
 * link to `/pontos`),
 * using a code, and last which points count, in detail. Each perk's
 * conditions are on its own page, not here (Afonso, 2026-12-21). Thresholds and dates come from the data, never from the
 * copy; "Que pontos contam" states the rule, then what it means today.
 */
export function PerksHowPage({
  thresholds,
  countsSince,
  points
}: {
  thresholds: number[]
  countsSince: Date
  /** The student's perk points; null when logged out. */
  points: number | null
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()

  const viewedRef = useRef(false)
  useEffect(() => {
    if (viewedRef.current) return
    viewedRef.current = true
    analytics.perks.howItWorksViewed({ isAuthenticated: points !== null })
  }, [points])

  const dates = windowDates(countsSince, lang)
  const windowId = lang === 'en' ? 'which-points-count' : 'que-pontos-contam'

  return (
    <div className="container mx-auto px-4 py-10 md:py-16">
      <div className="mx-auto max-w-2xl">
        <h1 className="mb-4 text-3xl font-semibold md:text-4xl">
          {t('how.title')}
        </h1>
        <p className="text-lg text-muted-foreground">{t('how.intro')}</p>
        {points !== null && (
          <p className="mt-3 font-medium text-foreground">
            {t('how.your_points', { count: points })}
          </p>
        )}

        <div className="mt-10 space-y-8">
          <Step marker={1} title={t('how.contribute_title')}>
            {thresholds.length > 0 && (
              <p>
                {t('how.unlock_body', {
                  count: thresholds.length,
                  first: thresholds[0],
                  last: thresholds[thresholds.length - 1]
                })}
              </p>
            )}
            <p>
              <Trans
                t={t}
                i18nKey="how.unlock_recent"
                components={[
                  <a key="window" href={`#${windowId}`} className={linkClass} />
                ]}
              />
            </p>
            <p>
              <Trans
                t={t}
                i18nKey="how.unlock_points_link"
                components={[
                  <Link
                    key="points"
                    to={getLocalePath('points', lang)}
                    className={linkClass}
                  />
                ]}
              />
            </p>
          </Step>
          <Step marker={2} title={t('how.choose_title')}>
            <p>
              <Trans
                t={t}
                i18nKey="how.choose_body"
                components={[
                  <Link
                    key="perks"
                    to={getLocalePath('perks', lang)}
                    className={linkClass}
                  />
                ]}
              />
            </p>
          </Step>
          <Step marker={3} title={t('how.use_title')}>
            <p>{t('how.use_body')}</p>
            <p>{t('how.use_personal')}</p>
          </Step>
          <Step
            marker={CalendarRange}
            title={t('how.window_title')}
            id={windowId}
          >
            <p className="font-medium text-foreground">
              {t('how.window_rule')}
            </p>
            <p>{t('how.window_today', dates)}</p>
            <p>{t('how.window_profile')}</p>
            <p>{t('how.window_codes')}</p>
          </Step>
        </div>

        <div className="mt-12 flex flex-wrap items-center gap-4">
          <Button asChild>
            <Link to={getLocalePath('perks', lang)}>{t('how.see_perks')}</Link>
          </Button>
          <Link to={getReviewPath(lang, 'perks')} className={linkClass}>
            {t('how.give_feedback')}
          </Link>
        </div>
      </div>
    </div>
  )
}
