import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import { useLang } from '~/hooks'
import { getLocalePath, getLoginPath, getReviewPath } from '~/utils/i18n-routes'

export interface PerksStudentPoints {
  points: number
  countsSince: Date
  /** Points of the next threshold up; null at the top. */
  nextMinPoints: number | null
}

/**
 * The top of `/vantagens` (plan step 14, Q26): a student's perk points and
 * the date they count from, what the next threshold needs, and how it works.
 * Signed out: one line on who perks are for (Essence 6, 7), and "Entrar".
 */
export function PerksPointsBanner({
  student,
  firstMinPoints
}: {
  student: PerksStudentPoints | null
  /** The lowest threshold: below it, "as primeiras vantagens". */
  firstMinPoints: number | null
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const location = useLocation()
  const linkClass =
    'font-medium text-primaryBlue underline-offset-4 hover:underline'
  const howItWorks = (
    <Link to={getLocalePath('points', lang)} className={linkClass}>
      {t('list.how_it_works')}
    </Link>
  )

  if (!student) {
    return (
      <div className="rounded-xl border border-border bg-card p-4 md:p-5">
        <p className="text-foreground">{t('list.intro')}</p>
        <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
          <Link
            to={getLoginPath(lang, location.pathname + location.search)}
            className="rounded-md bg-brand-solid px-3 py-1.5 font-medium text-white"
          >
            {t('list.login')}
          </Link>
          {howItWorks}
        </div>
      </div>
    )
  }

  const since = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'pt-PT', {
    timeZone: 'Europe/Lisbon',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(student.countsSince)
  const missing =
    student.nextMinPoints !== null
      ? Math.max(1, student.nextMinPoints - student.points)
      : null
  const belowFirst = firstMinPoints !== null && student.points < firstMinPoints

  return (
    <div className="rounded-xl border border-border bg-card p-4 md:p-5">
      <p className="text-lg font-semibold text-foreground">
        {t('list.points', { count: student.points })}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {t('list.counts_since', { date: since })}
      </p>
      {missing !== null && (
        <p className="mt-2 text-sm text-foreground">
          {belowFirst
            ? t('list.next_first', { count: missing })
            : t('list.next_more', { count: missing })}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
        {missing !== null && (
          <Link
            to={getReviewPath(lang, 'perks')}
            className="rounded-md bg-brand-solid px-3 py-1.5 font-medium text-white"
          >
            {t('list.give_feedback')}
          </Link>
        )}
        {howItWorks}
      </div>
    </div>
  )
}
