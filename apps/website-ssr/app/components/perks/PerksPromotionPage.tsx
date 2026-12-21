import { cn } from '@uni-feedback/ui'
import {
  ArrowLeft,
  CalendarClock,
  ExternalLink,
  Globe,
  MapPin,
  QrCode,
  ScrollText,
  Ticket,
  Unlock
} from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang } from '~/hooks'
import type { PerkPromotionPage } from '~/lib/perks.server'
import { analytics } from '~/utils/analytics'
import { getLocalePath } from '~/utils/i18n-routes'
import { CampusMap } from '../common/campusMap'
import { LocalizedText } from '../common/LocalizedText'
import { SchoolLogo } from '../common/SchoolLogo'
import { PerkAction } from './PerkAction'
import { PerkCard, PerkEndLabel } from './PerkCard'
import { PerkCodeCard } from './PerkCodeCard'
import { perkMapItems } from './perkMapItems'
import { perkState } from './perkState'
import { useClaimPerk } from './useClaimPerk'

/** One fact of the status row: points, end, codes left. */
function Fact({
  icon: Icon,
  strong = false,
  children
}: {
  icon: React.ComponentType<{ className?: string }>
  strong?: boolean
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm',
        strong ? 'font-medium text-foreground' : 'text-muted-foreground'
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      {children}
    </span>
  )
}

/** A block of the page's body: "Condições", "Como usar", "Onde". */
function Block({
  icon: Icon,
  title,
  children
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  children: ReactNode
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  )
}

/**
 * `/vantagens/:parceiro/:promocao` (plan step 15, D52; layout by Afonso,
 * 2026-12-21): first the partner's logo with the title beside it, and the
 * partner and its site under the title; then a row of facts (badge, points,
 * end, codes left); then the conditions, how to use it and where, each in
 * its own block. The action sits on the right on wide screens and stays in
 * view; on phones it comes before the blocks. Other perks close the page.
 */
export function PerksPromotionPage({
  page,
  now
}: {
  page: PerkPromotionPage
  now: Date
}) {
  const { t } = useTranslation('perks')
  const lang = useLang()
  const { promotion, decision, student, related } = page
  const { partner } = promotion
  const ended = promotion.lifecycle === 'ended'
  const state = perkState(decision, student, promotion.lifecycle)

  // D33: one event per page view, with the state the student found it in.
  const openedRef = useRef(false)
  useEffect(() => {
    if (openedRef.current) return
    openedRef.current = true
    analytics.perks.opened({
      promotionId: promotion.id,
      partnerSlug: partner.slug,
      threshold: promotion.minPoints,
      state
    })
  }, [promotion.id, promotion.minPoints, partner.slug, state])

  const mapItems = perkMapItems(partner, promotion.locations)
  const { card, busy, showCode, closeCode } = useClaimPerk(
    promotion.id,
    partner.slug
  )

  const action = (
    <PerkAction
      state={state}
      minPoints={promotion.minPoints}
      student={student}
      usesPerStudent={promotion.usesPerStudent}
      onShowCode={showCode}
      busy={busy}
    />
  )

  return (
    <div className="container mx-auto px-4 py-6 md:py-10">
      <PerkCodeCard card={card} surface="promotion_page" onClose={closeCode} />
      <div className="mx-auto max-w-5xl">
        <Link
          to={getLocalePath('perks', lang)}
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t('promotion.back')}
        </Link>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0">
            <div className="flex items-center gap-4 md:gap-5">
              <SchoolLogo
                logo={partner.logoUrl}
                name={partner.name}
                shortName={partner.name}
                size="lg"
                decorative
                className="size-20 p-1.5 md:size-24"
              />
              <div className="min-w-0">
                <h1
                  lang={promotion.copyLang}
                  className="text-2xl font-semibold text-balance md:text-3xl"
                >
                  {promotion.title}
                </h1>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="font-medium">{partner.name}</span>
                  {partner.website && (
                    <a
                      href={partner.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground hover:underline"
                    >
                      {t('promotion.website')}
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                  )}
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <span
                lang={promotion.copyLang}
                className="rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primaryBlue"
              >
                {promotion.badge}
              </span>
              <Fact icon={Unlock}>
                {t('promotion.points', { count: promotion.minPoints })}
              </Fact>
              {promotion.isOnline && (
                <Fact icon={Globe}>{t('card.online')}</Fact>
              )}
              {ended ? (
                <Fact icon={CalendarClock} strong>
                  {t('promotion.ended_button')}
                </Fact>
              ) : (
                promotion.expiresAt && (
                  <Fact icon={CalendarClock}>
                    <PerkEndLabel expiresAt={promotion.expiresAt} now={now} />
                  </Fact>
                )
              )}
              {ended ? null : promotion.soldOut ? (
                <Fact icon={Ticket} strong>
                  {t('card.sold_out')}
                </Fact>
              ) : (
                promotion.remaining !== null && (
                  <Fact icon={Ticket}>
                    {t('card.remaining', { count: promotion.remaining })}
                  </Fact>
                )
              )}
            </div>

            {/* On phones the action comes before the details */}
            <div className="mt-6 lg:hidden">{action}</div>

            <div className="mt-8 space-y-4">
              <Block icon={ScrollText} title={t('promotion.rules')}>
                <LocalizedText text={promotion.rules} />
              </Block>
              <Block icon={QrCode} title={t('promotion.how_to_redeem')}>
                <LocalizedText text={promotion.howToRedeem} />
              </Block>
              <Block icon={MapPin} title={t('promotion.where')}>
                {mapItems.length > 0 ? (
                  // The addresses fold under the map: beside it, one card
                  // next to a big map looked lost (Afonso, 2026-12-21)
                  <CampusMap
                    items={mapItems}
                    listCollapsed
                    labels={{
                      mapLabel: t('promotion.map_label', {
                        partner: partner.name
                      }),
                      hint: t('list.map_hint'),
                      listToggle: (count) =>
                        t('list.map_list_toggle', { count })
                    }}
                  />
                ) : (
                  <p className="text-muted-foreground">
                    {t('promotion.online_only')}
                  </p>
                )}
              </Block>
            </div>
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-20">{action}</div>
          </aside>
        </div>

        {related.length > 0 && (
          <section className="mt-12 border-t border-border pt-8">
            <h2 className="mb-4 text-xl font-semibold">
              {t('promotion.related')}
            </h2>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((other, position) => (
                <li key={other.id} className="flex">
                  <PerkCard
                    card={other}
                    now={now}
                    onClick={() =>
                      analytics.perks.cardClicked({
                        promotionId: other.id,
                        partnerSlug: other.partner.slug,
                        position,
                        from: 'related',
                        soldOut: other.soldOut
                      })
                    }
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
