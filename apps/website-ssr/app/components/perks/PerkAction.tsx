import type { perks } from '@uni-feedback/db'
import { Button } from '@uni-feedback/ui'
import { useTranslation } from 'react-i18next'
import { Link, useRevalidator } from 'react-router'
import { AuthenticatedButton } from '~/components/common/AuthenticatedButton'
import { useLang } from '~/hooks'
import type { PerkState } from '~/utils/analytics'
import { getLocalePath, getReviewPath } from '~/utils/i18n-routes'

type StudentState = perks.PromotionStudentState

/**
 * The promotion page's one action, by state (plan step 15, D52, D73): a strip
 * under the page's header, the message on the left and the button on the
 * right (stacked on phones; Afonso, 2026-12-21: a column beside the page took
 * too much room). Logged out ("Entra para desbloquear", the auth dialog with
 * `trigger: perks`), locked (points needed, "Dar feedback", how to earn
 * points), available ("Usar"), claimed ("Ver código", uses left), used up,
 * sold out, ended. "Usar" and "Ver código" are the same action: claim, show
 * the code.
 */
export function PerkAction({
  state,
  minPoints,
  student,
  usesPerStudent,
  onShowCode,
  busy = false
}: {
  state: PerkState
  minPoints: number
  student: StudentState | null
  usesPerStudent: number | null
  onShowCode: () => void
  busy?: boolean
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const revalidator = useRevalidator()
  const linkClass =
    'font-medium text-primaryBlue underline-offset-4 hover:underline'
  const howLink = (
    <Link to={getLocalePath('perks-how', lang)} className={linkClass}>
      {t('promotion.how_it_works')}
    </Link>
  )
  const disabled = (label: string) => (
    <Button className="w-full" size="lg" disabled>
      {label}
    </Button>
  )

  let message: React.ReactNode = null
  let controls: React.ReactNode = null
  switch (state) {
    case 'logged_out':
      message = t('promotion.logged_out_body', { count: minPoints })
      controls = (
        <AuthenticatedButton
          className="w-full"
          size="lg"
          // Signed in: the loader runs again and the button shows their state
          onClick={() => revalidator.revalidate()}
          authModalProps={{
            trigger: 'perks',
            title: t('promotion.logged_out_dialog_title'),
            description: t('promotion.logged_out_dialog_description')
          }}
        >
          {t('promotion.logged_out_button')}
        </AuthenticatedButton>
      )
      break
    case 'locked':
      message = (
        <>
          <span className="font-medium text-foreground">
            {t('promotion.locked_body', {
              min: minPoints,
              points: student?.points ?? 0
            })}
          </span>{' '}
          <Link to={getLocalePath('points', lang)} className={linkClass}>
            {t('promotion.locked_how_to_earn')}
          </Link>
        </>
      )
      controls = (
        <Button asChild className="w-full" size="lg">
          <Link to={getReviewPath(lang, 'perks')}>
            {t('promotion.locked_give_feedback')}
          </Link>
        </Button>
      )
      break
    case 'available':
      message = t('promotion.available_body')
      controls = (
        <Button
          className="w-full"
          size="lg"
          onClick={onShowCode}
          disabled={busy}
        >
          {t('promotion.available_button')}
        </Button>
      )
      break
    case 'claimed': {
      const usesLeft = student?.claim?.usesLeft ?? null
      message =
        usesLeft !== null && usesPerStudent !== null && usesPerStudent > 1
          ? t('promotion.uses_left', { left: usesLeft, total: usesPerStudent })
          : t('promotion.claimed_body')
      controls = (
        <Button
          className="w-full"
          size="lg"
          onClick={onShowCode}
          disabled={busy}
        >
          {t('promotion.claimed_button')}
        </Button>
      )
      break
    }
    case 'used_up':
      message = (
        <span className="font-medium text-foreground">
          {t('promotion.used_up_body')}
        </span>
      )
      controls = (
        <Button
          className="w-full"
          size="lg"
          variant="outline"
          onClick={onShowCode}
          disabled={busy}
        >
          {t('promotion.claimed_button')}
        </Button>
      )
      break
    case 'sold_out':
      message = t('promotion.sold_out_body')
      controls = disabled(t('promotion.sold_out_button'))
      break
    case 'ended':
      message = t('promotion.ended_body')
      controls = disabled(t('promotion.ended_button'))
      break
    case 'unavailable':
      message = t('promotion.unavailable_body')
      break
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between md:p-5">
      <div className="space-y-1 text-sm text-muted-foreground">
        <p>{message}</p>
        <p>{howLink}</p>
      </div>
      {controls && <div className="shrink-0 sm:w-56">{controls}</div>}
    </div>
  )
}
