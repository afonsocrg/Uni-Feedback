import { cn } from '@uni-feedback/ui'
import { Clock, Globe, Ticket } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import type { PerkCard as PerkCardData } from '~/lib/perks.server'
import { getPerksPromotionPath } from '~/utils/i18n-routes'
import { daysLeft } from '~/utils/perks'
import { SchoolLogo } from '../common/SchoolLogo'

/** "Acaba hoje", "Acaba em 3 dias" when close (D54); "Até 30 de junho" otherwise. */
export function PerkEndLabel({
  expiresAt,
  now
}: {
  expiresAt: Date | null
  now: Date
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const days = daysLeft(expiresAt, now)
  if (days === null || !expiresAt) return null
  if (days === 0) return <>{t('card.ends_today')}</>
  if (days === 1) return <>{t('card.ends_tomorrow')}</>
  if (days <= 7) return <>{t('card.ends_in', { count: days })}</>
  const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'pt-PT', {
    timeZone: 'Europe/Lisbon',
    day: 'numeric',
    month: 'long',
    // The year only when it isn't this one
    ...(expiresAt.getFullYear() !== now.getFullYear() && { year: 'numeric' })
  }).format(expiresAt)
  return <>{t('card.ends_on', { date })}</>
}

/**
 * A promotion in the list (D52, V6 as amended): the partner's logo, as tall
 * as the card (the promotion's photo is for its own page), partner, title,
 * badge, and at the bottom "Online", when it ends (a clock) and "Restam N
 * códigos" when capped (a ticket), "Esgotado"
 * greyed but listed. No student state, and no points (Afonso, 2026-12-21: the
 * promotion page has both).
 */
export function PerkCard({
  card,
  now,
  onClick
}: {
  card: PerkCardData
  now: Date
  onClick?: () => void
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const end = card.expiresAt ? (
    <PerkEndLabel expiresAt={card.expiresAt} now={now} />
  ) : null

  return (
    <Link
      to={getPerksPromotionPath(lang, card.partner.slug, card.id)}
      onClick={onClick}
      className={cn(
        'group flex w-full gap-4 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primaryBlue/40',
        card.soldOut && 'opacity-60'
      )}
    >
      <SchoolLogo
        logo={card.partner.logoUrl}
        name={card.partner.name}
        shortName={card.partner.name}
        size="lg"
        decorative
        className="h-auto min-h-20 w-20 self-stretch p-1.5 sm:w-24"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <p className="truncate text-sm text-muted-foreground">
            {card.partner.name}
          </p>
          <span
            lang={card.copyLang}
            className="shrink-0 rounded-md bg-primary/10 px-2 py-0.5 text-sm font-semibold text-primaryBlue"
          >
            {card.badge}
          </span>
        </div>
        <h2
          lang={card.copyLang}
          className="mt-0.5 font-medium text-foreground group-hover:text-primaryBlue"
        >
          {card.title}
        </h2>
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-xs text-muted-foreground">
          {card.isOnline && (
            <span className="inline-flex items-center gap-1">
              <Globe className="size-3" aria-hidden="true" />
              {t('card.online')}
            </span>
          )}
          {end && (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3" aria-hidden="true" />
              {end}
            </span>
          )}
          {card.soldOut ? (
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <Ticket className="size-3" aria-hidden="true" />
              {t('card.sold_out')}
            </span>
          ) : (
            card.remaining !== null && (
              <span className="inline-flex items-center gap-1">
                <Ticket className="size-3" aria-hidden="true" />
                {t('card.remaining', { count: card.remaining })}
              </span>
            )
          )}
        </div>
      </div>
    </Link>
  )
}
