import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import { getLocalePath } from '~/utils/i18n-routes'

export interface PerksStudentPoints {
  points: number
  countsSince: Date
  /** Points of the next threshold up; null at the top. */
  nextMinPoints: number | null
}

/**
 * The top of `/vantagens` (plan step 14, Q26): the title, then one short
 * line ending in a link to how perks work (Afonso, 2026-12-21: not a button). Signed in: the student's perk points and
 * what the next threshold needs; signed out: who perks are for (Essence 6, 7).
 * Kept to one line on purpose (Afonso, 2026-12-20: the card it replaced took
 * too much room above the perks); the explaining lives on the linked page.
 */
export function PerksHeader({
  student,
  firstMinPoints
}: {
  student: PerksStudentPoints | null
  /** The lowest threshold: below it, "as primeiras vantagens". */
  firstMinPoints: number | null
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()

  let line: string
  if (!student) {
    line = t('list.intro')
  } else {
    const missing =
      student.nextMinPoints !== null
        ? Math.max(1, student.nextMinPoints - student.points)
        : null
    const belowFirst =
      firstMinPoints !== null && student.points < firstMinPoints
    line = t('list.points', { count: student.points })
    if (missing !== null)
      line +=
        ' ' +
        (belowFirst
          ? t('list.next_first', { count: missing })
          : t('list.next_more', { count: missing }))
  }

  return (
    <div className="mb-6">
      <h1 className="text-2xl font-semibold md:text-3xl">{t('list.title')}</h1>
      <p className="mt-1 text-muted-foreground">
        {line}{' '}
        <Link
          to={getLocalePath('perks-how', lang)}
          className="font-medium whitespace-nowrap text-primaryBlue underline-offset-4 hover:underline"
        >
          {t('list.how_it_works')}
        </Link>
      </p>
    </div>
  )
}
