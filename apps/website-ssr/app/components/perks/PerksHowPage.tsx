import { Button } from '@uni-feedback/ui'
import { CalendarRange, QrCode, ScrollText, Store, Unlock } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import { analytics } from '~/utils/analytics'
import { getLocalePath, getReviewPath } from '~/utils/i18n-routes'

const linkClass =
  'font-medium text-primaryBlue underline-offset-4 hover:underline'

function Step({
  icon: Icon,
  title,
  children
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  children: ReactNode
}) {
  return (
    <section className="flex gap-4">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
        <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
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
 * `/vantagens/como-funciona` (Afonso, 2026-12-20, Q30): how perks work, in
 * five short steps, starting from the perks themselves and then how points
 * unlock them, with a link to `/pontos` for how to earn them (`/pontos` links
 * back where it says what points are for). Thresholds and dates come from the
 * data, never from the copy; "Que pontos contam" states the rule, then what
 * it means today.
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
          <Step icon={Store} title={t('how.perks_title')}>
            <p>
              <Trans
                t={t}
                i18nKey="how.perks_body"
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
          <Step icon={Unlock} title={t('how.unlock_title')}>
            {thresholds.length > 0 && (
              <p>
                {t('how.unlock_body', {
                  count: thresholds.length,
                  first: thresholds[0],
                  last: thresholds[thresholds.length - 1]
                })}
              </p>
            )}
            <p>{t('how.unlock_not_spent')}</p>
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
          <Step icon={QrCode} title={t('how.use_title')}>
            <p>{t('how.use_body')}</p>
            <p>{t('how.use_personal')}</p>
          </Step>
          <Step icon={CalendarRange} title={t('how.window_title')}>
            <p className="font-medium text-foreground">
              {t('how.window_rule')}
            </p>
            <p>{t('how.window_today', dates)}</p>
            <p>{t('how.window_profile')}</p>
            <p>{t('how.window_codes')}</p>
          </Step>
          <Step icon={ScrollText} title={t('how.rules_title')}>
            <p>{t('how.rules_body')}</p>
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
