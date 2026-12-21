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
 * The promotion page's one action, by state (plan step 15, D52, D73):
 * logged out ("Entra para desbloquear", the auth dialog with `trigger:
 * perks`), locked (points needed, "Dar feedback", how to earn points),
 * available ("Usar"), claimed ("Ver código", uses left), used up, sold out,
 * ended. "Usar" and "Ver código" are the same action: claim, show the code.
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
  const body = (text: string) => (
    <p className="text-sm text-muted-foreground">{text}</p>
  )
  const disabled = (label: string) => (
    <Button className="w-full" size="lg" disabled>
      {label}
    </Button>
  )

  let content: React.ReactNode
  switch (state) {
    case 'logged_out':
      content = (
        <>
          {body(t('promotion.logged_out_body', { count: minPoints }))}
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
        </>
      )
      break
    case 'locked':
      content = (
        <>
          <p className="font-medium text-foreground">
            {t('promotion.locked_body', {
              min: minPoints,
              points: student?.points ?? 0
            })}
          </p>
          <Button asChild className="w-full" size="lg">
            <Link to={getReviewPath(lang, 'perks')}>
              {t('promotion.locked_give_feedback')}
            </Link>
          </Button>
          <Link to={getLocalePath('points', lang)} className={linkClass}>
            {t('promotion.locked_how_to_earn')}
          </Link>
        </>
      )
      break
    case 'available':
      content = (
        <>
          <Button
            className="w-full"
            size="lg"
            onClick={onShowCode}
            disabled={busy}
          >
            {t('promotion.available_button')}
          </Button>
          {body(t('promotion.available_body'))}
        </>
      )
      break
    case 'claimed': {
      const usesLeft = student?.claim?.usesLeft ?? null
      content = (
        <>
          <Button
            className="w-full"
            size="lg"
            onClick={onShowCode}
            disabled={busy}
          >
            {t('promotion.claimed_button')}
          </Button>
          {usesLeft !== null &&
            usesPerStudent !== null &&
            usesPerStudent > 1 &&
            body(
              t('promotion.uses_left', {
                left: usesLeft,
                total: usesPerStudent
              })
            )}
        </>
      )
      break
    }
    case 'used_up':
      content = (
        <>
          <p className="font-medium text-foreground">
            {t('promotion.used_up_body')}
          </p>
          <Button
            className="w-full"
            size="lg"
            variant="outline"
            onClick={onShowCode}
            disabled={busy}
          >
            {t('promotion.claimed_button')}
          </Button>
        </>
      )
      break
    case 'sold_out':
      content = (
        <>
          {disabled(t('promotion.sold_out_button'))}
          {body(t('promotion.sold_out_body'))}
        </>
      )
      break
    case 'ended':
      content = (
        <>
          {disabled(t('promotion.ended_button'))}
          {body(t('promotion.ended_body'))}
        </>
      )
      break
    case 'unavailable':
      content = body(t('promotion.unavailable_body'))
      break
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4 md:p-5">
      {content}
      <div className="border-t border-border pt-3 text-sm">
        <Link to={getLocalePath('perks-how', lang)} className={linkClass}>
          {t('promotion.how_it_works')}
        </Link>
      </div>
    </div>
  )
}
